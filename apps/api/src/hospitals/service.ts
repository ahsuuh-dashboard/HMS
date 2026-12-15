import mongoose, { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import type { HospitalDraft } from "@medaxis/validation";
import { HttpError } from "../http-error.js";
import { digest, hashPassword, mintToken } from "../auth/crypto.js";
import {
  Hospital,
  Membership,
  Permission,
  PlatformAudit,
  Role,
  RolePermission,
  Session,
  Subscription,
  User,
} from "../auth/models.js";
import {
  InitialAdminInvite,
  HospitalOnboarding,
  HospitalSettings,
} from "./models.js";
import {
  initialAdminPermissions,
  type patchProfileSchema,
  type settingsSchema,
} from "./contracts.js";

type Actor = { id: Types.ObjectId; requestId: string };
const defaults = { timeZone: "UTC", locale: "en-US", currency: "USD" };
const profileFields =
  "name code status contactName email phone address city createdAt updatedAt";
const notFound = () =>
  new HttpError(404, "HOSPITAL_NOT_FOUND", "Hospital not found.");
const conflict = () =>
  new HttpError(
    409,
    "HOSPITAL_CONFLICT",
    "Hospital code or administrator email is already in use.",
  );
const inviteInvalid = () =>
  new HttpError(
    400,
    "INVITATION_INVALID",
    "The invitation is unavailable or expired.",
  );
const duplicate = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === 11000;
const expires = () => new Date(Date.now() + 24 * 60 * 60 * 1000);

function audit(
  event: string,
  targetId: Types.ObjectId,
  actor: Actor,
  session: ClientSession,
) {
  return new PlatformAudit({
    event,
    targetId,
    actorId: actor.id,
    requestId: actor.requestId,
    outcome: "SUCCESS",
    occurredAt: new Date(),
  }).save({ session });
}

export async function getHospital(id: Types.ObjectId) {
  const hospital = await Hospital.findById(id).select(profileFields).lean();
  if (!hospital) throw notFound();
  const [subscription, settings, invitation] = await Promise.all([
    Subscription.findOne({ hospitalId: id })
      .select("planCode status startsAt endsAt -_id")
      .lean(),
    HospitalSettings.findOne({ hospitalId: id })
      .select("timeZone locale currency -_id")
      .lean(),
    InitialAdminInvite.findOne({ hospitalId: id })
      .select("expiresAt acceptedAt -_id")
      .lean(),
  ]);
  return {
    ...hospital,
    subscription,
    settings: settings ?? defaults,
    invitation,
  };
}

export async function listHospitals(filters: {
  limit?: number | undefined;
  after?: string | undefined;
  status?: "ACTIVE" | "SUSPENDED" | undefined;
}) {
  const limit = filters.limit ?? 25;
  const rows = await Hospital.find({
    ...(filters.after
      ? { _id: { $gt: new Types.ObjectId(filters.after) } }
      : {}),
    ...(filters.status ? { status: filters.status } : {}),
  })
    .select("name code status city createdAt")
    .sort({ _id: 1 })
    .limit(limit + 1)
    .lean();
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor: rows.length > limit ? String(items.at(-1)?._id) : null,
  };
}

export async function onboardHospital(
  input: HospitalDraft,
  key: string,
  actor: Actor,
  mailAvailable: boolean,
) {
  const { planId, adminName, adminEmail: suppliedEmail, ...profile } = input;
  const adminEmail = suppliedEmail.toLowerCase();
  const fingerprint = digest(JSON.stringify({ ...input, adminEmail }));
  async function replay() {
    const existing = await HospitalOnboarding.findOne({
      actorId: actor.id,
      key,
    }).lean();
    if (!existing) return null;
    if (existing.fingerprint !== fingerprint)
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "The request key was already used with different data.",
      );
    return { id: existing.hospitalId, replayed: true as const };
  }
  const prior = await replay();
  if (prior) return prior;
  if (!mailAvailable)
    throw new HttpError(
      503,
      "INVITATION_UNAVAILABLE",
      "Invitation delivery is unavailable.",
    );
  const token = mintToken();
  const passwordHash = await hashPassword(mintToken());
  try {
    return await mongoose.connection.transaction(async (session) => {
      if (await User.exists({ email: adminEmail }).session(session))
        throw conflict();
      const hospital = await new Hospital(profile).save({ session });
      await new HospitalOnboarding({
        hospitalId: hospital._id,
        actorId: actor.id,
        key,
        fingerprint,
      }).save({ session });
      await new HospitalSettings({
        hospitalId: hospital._id,
        ...defaults,
      }).save({ session });
      await new Subscription({
        hospitalId: hospital._id,
        planCode: planId,
        status: "ACTIVE",
        startsAt: new Date(),
      }).save({ session });
      const user = await new User({
        name: adminName,
        email: adminEmail,
        accountType: "HOSPITAL_USER",
        status: "INVITED",
        passwordHash,
      }).save({ session });
      const role = await new Role({
        hospitalId: hospital._id,
        name: "Hospital Administrator",
      }).save({ session });
      for (const permission of initialAdminPermissions) {
        await Permission.updateOne(
          { key: permission, scope: "HOSPITAL" },
          { $setOnInsert: { key: permission, scope: "HOSPITAL" } },
          { upsert: true, session },
        );
      }
      await RolePermission.insertMany(
        initialAdminPermissions.map((permission) => ({
          hospitalId: hospital._id,
          roleId: role._id,
          permission,
        })),
        { session },
      );
      const membership = await new Membership({
        hospitalId: hospital._id,
        userId: user._id,
        roleId: role._id,
        status: "INVITED",
      }).save({ session });
      await new InitialAdminInvite({
        hospitalId: hospital._id,
        userId: user._id,
        membershipId: membership._id,
        tokenDigest: digest(token),
        expiresAt: expires(),
      }).save({ session });
      await audit("HOSPITAL_CREATED", hospital._id, actor, session);
      return {
        id: hospital._id,
        replayed: false as const,
        token,
        email: adminEmail,
      };
    });
  } catch (error) {
    if (
      duplicate(error) ||
      (error instanceof HttpError && error.code === "HOSPITAL_CONFLICT")
    ) {
      const existing = await replay();
      if (existing) return existing;
      throw conflict();
    }
    throw error;
  }
}

export async function updateProfile(
  id: Types.ObjectId,
  fields: z.infer<typeof patchProfileSchema>,
  actor: Actor,
) {
  try {
    await mongoose.connection.transaction(async (session) => {
      const result = await Hospital.updateOne(
        { _id: id },
        { $set: fields },
        { session, runValidators: true },
      );
      if (!result.matchedCount) throw notFound();
      await audit("HOSPITAL_PROFILE_UPDATED", id, actor, session);
    });
  } catch (error) {
    if (duplicate(error)) throw conflict();
    throw error;
  }
}

export async function updateStatus(
  id: Types.ObjectId,
  status: "ACTIVE" | "SUSPENDED",
  actor: Actor,
) {
  await mongoose.connection.transaction(async (session) => {
    const previous = await Hospital.findById(id)
      .select("status")
      .session(session)
      .lean();
    if (!previous) throw notFound();
    if (previous.status === status) return;
    await Hospital.updateOne(
      { _id: id },
      { $set: { status }, $inc: { lifecycleVersion: 1 } },
      { session },
    );
    if (status === "SUSPENDED") {
      const members = await Membership.find({ hospitalId: id })
        .distinct("_id")
        .session(session);
      await Session.deleteMany({ membershipId: { $in: members } }, { session });
    }
    await audit(
      status === "ACTIVE" ? "HOSPITAL_ACTIVATED" : "HOSPITAL_SUSPENDED",
      id,
      actor,
      session,
    );
  });
}

export async function assignPlan(
  id: Types.ObjectId,
  planCode: HospitalDraft["planId"],
  actor: Actor,
) {
  await mongoose.connection.transaction(async (session) => {
    if (!(await Hospital.exists({ _id: id }).session(session)))
      throw notFound();
    const previous = await Subscription.findOne({ hospitalId: id })
      .session(session)
      .lean();
    if (
      previous?.planCode === planCode &&
      previous.status === "ACTIVE" &&
      !previous.endsAt
    )
      return;
    await Subscription.updateOne(
      { hospitalId: id },
      {
        $set: { planCode, status: "ACTIVE", startsAt: new Date() },
        $unset: { endsAt: 1 },
      },
      { upsert: true, session },
    );
    await audit("HOSPITAL_SUBSCRIPTION_ASSIGNED", id, actor, session);
  });
}

export async function updateSettings(
  id: Types.ObjectId,
  values: z.infer<typeof settingsSchema>,
  actor: Actor,
) {
  await mongoose.connection.transaction(async (session) => {
    if (!(await Hospital.exists({ _id: id }).session(session)))
      throw notFound();
    await HospitalSettings.updateOne(
      { hospitalId: id },
      { $set: values },
      { upsert: true, session },
    );
    await audit("HOSPITAL_SETTINGS_UPDATED", id, actor, session);
  });
}

export async function reissueInvitation(id: Types.ObjectId, actor: Actor) {
  const token = mintToken();
  return mongoose.connection.transaction(async (session) => {
    const hospital = await Hospital.updateOne(
      { _id: id, status: "ACTIVE" },
      { $inc: { lifecycleVersion: 1 } },
      { session },
    );
    if (!hospital.matchedCount)
      throw new HttpError(
        409,
        "HOSPITAL_INACTIVE",
        "An active hospital is required.",
      );
    const invitation = await InitialAdminInvite.findOneAndUpdate(
      { hospitalId: id, acceptedAt: { $exists: false } },
      { $set: { tokenDigest: digest(token), expiresAt: expires() } },
      { session },
    ).lean();
    if (!invitation)
      throw new HttpError(
        409,
        "INVITATION_UNAVAILABLE",
        "There is no pending administrator invitation.",
      );
    const user = await User.findOne({
      _id: invitation.userId,
      status: "INVITED",
    })
      .select("email")
      .session(session)
      .lean();
    if (!user) throw inviteInvalid();
    await audit("HOSPITAL_INVITATION_REISSUED", id, actor, session);
    return { email: user.email, token };
  });
}

export async function acceptInvitation(
  token: string,
  password: string,
  requestId: string,
) {
  const tokenDigest = digest(token);
  const pending = () => ({
    tokenDigest,
    expiresAt: { $gt: new Date() },
    acceptedAt: { $exists: false },
  });
  if (!(await InitialAdminInvite.exists(pending()))) throw inviteInvalid();
  const passwordHash = await hashPassword(password);
  await mongoose.connection.transaction(async (session) => {
    const invitation = await InitialAdminInvite.findOneAndUpdate(
      pending(),
      { $set: { acceptedAt: new Date() } },
      { session },
    ).lean();
    if (!invitation) throw inviteInvalid();
    const hospital = await Hospital.updateOne(
      { _id: invitation.hospitalId, status: "ACTIVE" },
      { $inc: { lifecycleVersion: 1 } },
      { session },
    );
    if (!hospital.matchedCount) throw inviteInvalid();
    const membership = await Membership.updateOne(
      {
        _id: invitation.membershipId,
        hospitalId: invitation.hospitalId,
        userId: invitation.userId,
        status: "INVITED",
      },
      { $set: { status: "ACTIVE" } },
      { session },
    );
    if (!membership.matchedCount) throw inviteInvalid();
    const user = await User.updateOne(
      {
        _id: invitation.userId,
        status: "INVITED",
        accountType: "HOSPITAL_USER",
      },
      {
        $set: { status: "ACTIVE", passwordHash },
        $inc: { credentialVersion: 1 },
      },
      { session },
    );
    if (!user.matchedCount) throw inviteInvalid();
    await audit(
      "HOSPITAL_INVITATION_ACCEPTED",
      invitation.hospitalId,
      { id: invitation.userId, requestId },
      session,
    );
  });
}
