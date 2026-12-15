import mongoose, { Types, type ClientSession } from "mongoose";
import type { z } from "zod";
import { HttpError } from "../http-error.js";
import { resolveTenant, type TenantContext } from "../auth/authorization.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import {
  digest,
  hashPassword,
  mintToken,
  verifyPassword,
} from "../auth/crypto.js";
import {
  Hospital,
  HospitalAudit,
  Membership,
  Permission,
  Role,
  RolePermission,
  Session,
  User,
} from "../auth/models.js";
import { Department, StaffInvitation, StaffProfile } from "./models.js";
import {
  delegablePermissions,
  ownerRoleName,
  type staffInviteInput,
  type staffPatchInput,
} from "./contracts.js";

type Scope = {
  tenant: TenantContext;
  auth: AuthenticatedSession;
  permission: string;
  requestId: string;
};
type Write = { tenant: TenantContext; db: ClientSession; requestId: string };
const oid = (id: string) => new Types.ObjectId(id);
const missing = () =>
  new HttpError(
    404,
    "WORKFORCE_NOT_FOUND",
    "The hospital record was not found.",
  );
const forbidden = () =>
  new HttpError(
    403,
    "WORKFORCE_FORBIDDEN",
    "The requested workforce change exceeds your authority.",
  );
const invalidInvite = () =>
  new HttpError(
    400,
    "INVITATION_INVALID",
    "The invitation or account credentials are unavailable.",
  );
const expiry = () => new Date(Date.now() + 86_400_000);

function audit(
  { tenant, db, requestId }: Write,
  event: string,
  targetId: Types.ObjectId,
) {
  return new HospitalAudit({
    hospitalId: tenant.hospitalId,
    actorId: tenant.userId,
    outcome: "SUCCESS",
    event,
    targetId,
    requestId,
    occurredAt: new Date(),
  }).save({ session: db });
}
async function lockHospital(hospitalId: Types.ObjectId, db: ClientSession) {
  const result = await Hospital.updateOne(
    { _id: hospitalId, status: "ACTIVE" },
    { $inc: { workforceVersion: 1 } },
    { session: db },
  );
  return Boolean(result.matchedCount);
}
async function write<T>(scope: Scope, action: (context: Write) => Promise<T>) {
  try {
    return await mongoose.connection.transaction(async (db) => {
      if (!(await lockHospital(scope.tenant.hospitalId, db))) throw forbidden();
      const { account, record } = scope.auth;
      const user = await User.exists({
        _id: account._id,
        status: "ACTIVE",
        credentialVersion: account.credentialVersion,
      }).session(db);
      const current =
        user && (await resolveTenant(account, record.membershipId, db));
      if (
        !current ||
        !current.permissions.includes(scope.permission) ||
        !current.hospitalId.equals(scope.tenant.hospitalId)
      )
        throw forbidden();
      return action({ tenant: current, db, requestId: scope.requestId });
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 11000)
      throw new HttpError(
        409,
        "WORKFORCE_CONFLICT",
        "A matching hospital record already exists.",
      );
    throw error;
  }
}
export function pagination(query: {
  limit?: number | undefined;
  after?: string | undefined;
}) {
  const limit = query.limit ?? 25;
  return {
    limit,
    filter: query.after ? { _id: { $gt: oid(query.after) } } : {},
    result<T extends { _id: Types.ObjectId }>(rows: T[]) {
      const items = rows.slice(0, limit);
      return {
        items,
        nextCursor: rows.length > limit ? String(items.at(-1)?._id) : null,
      };
    },
  };
}
type PageQuery = Parameters<typeof pagination>[0];

export async function departments(
  { hospitalId }: TenantContext,
  query: PageQuery,
) {
  const page = pagination(query);
  return page.result(
    await Department.find({ hospitalId, ...page.filter })
      .sort({ _id: 1 })
      .limit(page.limit + 1)
      .lean(),
  );
}
export function saveDepartment(
  scope: Scope,
  name: string,
  id?: Types.ObjectId,
) {
  return write(scope, async (context) => {
    const {
      db,
      tenant: { hospitalId },
    } = context;
    const normalized = name.replace(/\s+/g, " ");
    const fields = { name: normalized, nameKey: normalized.toLowerCase() };
    const saved = id
      ? await Department.findOneAndUpdate(
          { _id: id, hospitalId },
          { $set: fields },
          { session: db, returnDocument: "after" },
        ).lean()
      : await new Department({ hospitalId, ...fields }).save({ session: db });
    if (!saved) throw missing();
    await audit(
      context,
      id ? "DEPARTMENT_UPDATED" : "DEPARTMENT_CREATED",
      saved._id,
    );
    return saved;
  });
}
async function departmentReference(
  { tenant: { hospitalId }, db }: Write,
  value?: string | null,
) {
  if (!value) return null;
  const id = oid(value);
  if (!(await Department.exists({ _id: id, hospitalId }).session(db)))
    throw missing();
  return id;
}
async function scopedRole(
  { tenant: { hospitalId }, db }: Write,
  id: Types.ObjectId,
) {
  const role = await Role.findOne({ _id: id, hospitalId }).session(db).lean();
  if (!role) throw missing();
  if (role.name.toLowerCase() === ownerRoleName.toLowerCase())
    throw forbidden();
  return role;
}
async function ensureDelegable({ tenant, db }: Write, keys: readonly string[]) {
  const unique = [...new Set(keys)];
  const allowed = new Set<string>(delegablePermissions);
  if (
    unique.some((key) => !allowed.has(key) || !tenant.permissions.includes(key))
  )
    throw forbidden();
  const count = await Permission.countDocuments({
    key: { $in: unique },
    scope: "HOSPITAL",
  }).session(db);
  if (count !== unique.length) throw forbidden();
  return unique;
}
async function assignable(context: Write, roleId: Types.ObjectId) {
  const role = await scopedRole(context, roleId);
  const grants = await RolePermission.find({
    hospitalId: context.tenant.hospitalId,
    roleId,
  })
    .session(context.db)
    .select("permission")
    .lean();
  await ensureDelegable(
    context,
    grants.map(({ permission }) => permission),
  );
  return role;
}
export async function roles({ hospitalId }: TenantContext, query: PageQuery) {
  const page = pagination(query);
  const visible = await Role.find({ hospitalId, ...page.filter })
    .sort({ _id: 1 })
    .limit(page.limit + 1)
    .lean();
  const grants = await RolePermission.find({
    hospitalId,
    roleId: { $in: visible.map(({ _id }) => _id) },
    permission: { $not: /^platform\./ },
  })
    .select("roleId permission")
    .lean();
  return page.result(
    visible.map((role) => ({
      ...role,
      permissions: grants
        .filter(({ roleId }) => roleId.equals(role._id))
        .map(({ permission }) => permission)
        .sort(),
    })),
  );
}
export function saveRole(
  scope: Scope,
  permissions: string[],
  name?: string,
  id?: Types.ObjectId,
) {
  return write(scope, async (context) => {
    const {
      tenant: { hospitalId },
      db,
    } = context;
    const desired = await ensureDelegable(context, permissions);
    const normalized = name?.replace(/\s+/g, " ");
    if (normalized?.toLowerCase() === ownerRoleName.toLowerCase())
      throw forbidden();
    const role = id
      ? await assignable(context, id)
      : await new Role({
          hospitalId,
          name: normalized,
          nameKey: normalized?.toLowerCase(),
        }).save({ session: db });
    if (id)
      await RolePermission.deleteMany(
        { hospitalId, roleId: id },
        { session: db },
      );
    if (desired.length)
      await RolePermission.insertMany(
        desired.map((permission) => ({
          hospitalId,
          roleId: role._id,
          permission,
        })),
        { session: db },
      );
    await audit(
      context,
      id ? "ROLE_PERMISSIONS_UPDATED" : "ROLE_CREATED",
      role._id,
    );
    return { _id: role._id, name: role.name, permissions: desired };
  });
}
export async function staff({ hospitalId }: TenantContext, query: PageQuery) {
  const page = pagination(query);
  const profiles = await StaffProfile.find({ hospitalId, ...page.filter })
    .sort({ _id: 1 })
    .limit(page.limit + 1)
    .lean();
  const memberships = await Membership.find({
    hospitalId,
    _id: { $in: profiles.map(({ membershipId }) => membershipId) },
  })
    .select("roleId status")
    .lean();
  const byId = new Map(
    memberships.map((record) => [String(record._id), record]),
  );
  return page.result(
    profiles.map((profile) => ({
      ...profile,
      membership: byId.get(String(profile.membershipId)) ?? null,
    })),
  );
}
export function invite(scope: Scope, input: z.infer<typeof staffInviteInput>) {
  return write(scope, async (context) => {
    if (!context.tenant.permissions.includes("roles.manage")) throw forbidden();
    const {
      tenant: { hospitalId },
      db,
    } = context;
    const role = await assignable(context, oid(input.roleId));
    const departmentId = await departmentReference(context, input.departmentId);
    const existing = await User.findOne({ email: input.email })
      .select("accountType status")
      .session(db)
      .lean();
    if (
      existing &&
      (existing.accountType !== "HOSPITAL_USER" || existing.status !== "ACTIVE")
    )
      throw new HttpError(
        409,
        "STAFF_INVITATION_CONFLICT",
        "This account cannot receive a staff invitation.",
      );
    const user =
      existing ??
      (await new User({
        name: input.displayName,
        email: input.email,
        accountType: "HOSPITAL_USER",
        status: "INVITED",
        passwordHash: await hashPassword(mintToken()),
      }).save({ session: db }));
    const membership = await new Membership({
      hospitalId,
      userId: user._id,
      roleId: role._id,
      status: "INVITED",
    }).save({ session: db });
    const profile = await new StaffProfile({
      hospitalId,
      membershipId: membership._id,
      displayName: input.displayName,
      email: input.email,
      jobTitle: input.jobTitle,
      kind: input.kind,
      departmentId,
    }).save({ session: db });
    const token = mintToken();
    await new StaffInvitation({
      hospitalId,
      membershipId: membership._id,
      userId: user._id,
      tokenDigest: digest(token),
      expiresAt: expiry(),
    }).save({ session: db });
    await audit(context, "STAFF_INVITED", profile._id);
    return { id: profile._id, email: input.email, token };
  });
}
async function targetStaff(context: Write, id: Types.ObjectId) {
  const {
    tenant: { hospitalId },
    db,
  } = context;
  const profile = await StaffProfile.findOne({ _id: id, hospitalId }).session(
    db,
  );
  if (!profile) throw missing();
  const member = await Membership.findOne({
    _id: profile.membershipId,
    hospitalId,
  }).session(db);
  if (!member) throw missing();
  await assignable(context, member.roleId);
  return { profile, member };
}
export function patchStaff(
  scope: Scope,
  id: Types.ObjectId,
  fields: z.infer<typeof staffPatchInput>,
) {
  return write(scope, async (context) => {
    const { db, tenant } = context;
    const { profile, member } = await targetStaff(context, id);
    const { roleId, status, departmentId, ...details } = fields;
    if ((roleId || status) && member._id.equals(tenant.membershipId))
      throw forbidden();
    if (roleId) {
      if (!tenant.permissions.includes("roles.manage")) throw forbidden();
      member.roleId = (await assignable(context, oid(roleId)))._id;
    }
    if (status) {
      if (member.status === "INVITED")
        throw new HttpError(
          409,
          "INVITATION_PENDING",
          "The employee must accept the invitation first.",
        );
      member.status = status;
      if (status === "SUSPENDED")
        await Session.deleteMany(
          { membershipId: member._id, userId: member.userId },
          { session: db },
        );
    }
    if (departmentId !== undefined)
      profile.departmentId = await departmentReference(context, departmentId);
    profile.set(details);
    await member.save({ session: db });
    await profile.save({ session: db });
    await audit(context, "STAFF_UPDATED", profile._id);
    return {
      ...profile.toObject(),
      membership: { roleId: member.roleId, status: member.status },
    };
  });
}
export function reissue(scope: Scope, id: Types.ObjectId) {
  return write(scope, async (context) => {
    const { profile, member } = await targetStaff(context, id);
    if (member.status !== "INVITED") throw invalidInvite();
    const token = mintToken();
    const result = await StaffInvitation.updateOne(
      {
        hospitalId: context.tenant.hospitalId,
        membershipId: member._id,
        acceptedAt: { $exists: false },
      },
      { $set: { tokenDigest: digest(token), expiresAt: expiry() } },
      { session: context.db },
    );
    if (!result.matchedCount) throw invalidInvite();
    await audit(context, "STAFF_INVITATION_REISSUED", id);
    return { email: profile.email, token };
  });
}
export async function acceptStaff(
  token: string,
  password: string,
  requestId: string,
) {
  const pending = () => ({
    tokenDigest: digest(token),
    expiresAt: { $gt: new Date() },
    acceptedAt: { $exists: false },
  });
  const invitation = await StaffInvitation.findOne(pending()).lean();
  const user =
    invitation &&
    (await User.findOne({
      _id: invitation.userId,
      accountType: "HOSPITAL_USER",
    })
      .select("+passwordHash status credentialVersion")
      .lean());
  if (!invitation || !user || user.status === "SUSPENDED")
    throw invalidInvite();
  const existing = user.status === "ACTIVE";
  if (existing && !(await verifyPassword(user.passwordHash, password)))
    throw invalidInvite();
  if (!existing && password.length < 12)
    throw new HttpError(
      422,
      "PASSWORD_TOO_SHORT",
      "Use at least 12 characters for a new password.",
    );
  const passwordHash = existing ? undefined : await hashPassword(password);
  await mongoose.connection.transaction(async (db) => {
    if (!(await lockHospital(invitation.hospitalId, db))) throw invalidInvite();
    const consumed = await StaffInvitation.updateOne(
      { ...pending(), _id: invitation._id, hospitalId: invitation.hospitalId },
      { $set: { acceptedAt: new Date() } },
      { session: db },
    );
    if (!consumed.matchedCount) throw invalidInvite();
    const account = {
      _id: user._id,
      accountType: "HOSPITAL_USER" as const,
      status: user.status,
      credentialVersion: user.credentialVersion,
    };
    // A write fence on the account serializes acceptance with concurrent password resets.
    const validated = await User.updateOne(
      account,
      passwordHash
        ? {
            $set: { passwordHash, status: "ACTIVE" },
            $inc: { credentialVersion: 1 },
          }
        : { $inc: { membershipAcceptanceVersion: 1 } },
      { session: db },
    );
    if (!validated.matchedCount) throw invalidInvite();
    const member = await Membership.findOne({
      _id: invitation.membershipId,
      hospitalId: invitation.hospitalId,
      userId: user._id,
      status: "INVITED",
    }).session(db);
    if (
      !member ||
      !(await Role.exists({
        _id: member.roleId,
        hospitalId: invitation.hospitalId,
      }).session(db))
    )
      throw invalidInvite();
    member.status = "ACTIVE";
    await member.save({ session: db });
    await new HospitalAudit({
      hospitalId: invitation.hospitalId,
      actorId: user._id,
      targetId: member._id,
      event: "STAFF_INVITATION_ACCEPTED",
      outcome: "SUCCESS",
      requestId,
      occurredAt: new Date(),
    }).save({ session: db });
  });
}
