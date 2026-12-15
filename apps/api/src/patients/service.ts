import { randomBytes } from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import type { PatientInput } from "@medaxis/validation";
import { resolveTenant, type TenantContext } from "../auth/authorization.js";
import { digest } from "../auth/crypto.js";
import { HospitalAudit, User } from "../auth/models.js";
import type { AuthenticatedSession } from "../auth/sessions.js";
import { HttpError } from "../http-error.js";
import { Patient, PatientEvent } from "./models.js";

type PatientStatus = "ACTIVE" | "INACTIVE";
type Access = { tenant: TenantContext; requestId: string };
type WriteAccess = Access & { auth: AuthenticatedSession; permission: string };
type Page = { limit?: number | undefined; after?: string | undefined };
type SummaryRecord = {
  _id: Types.ObjectId;
  patientNumber: string;
  fullName: string;
  status: PatientStatus;
};
const missing = () =>
  new HttpError(404, "PATIENT_NOT_FOUND", "Patient record not found.");
const stale = () =>
  new HttpError(
    409,
    "PATIENT_VERSION_CONFLICT",
    "This record changed. Reload it before saving.",
  );
const summaryFields = "patientNumber fullName status";
const profileFields =
  summaryFields +
  " birthDate sex phone address emergencyName emergencyPhone version createdAt updatedAt";

function summarize({ _id, patientNumber, fullName, status }: SummaryRecord) {
  return { id: String(_id), patientNumber, fullName, status };
}
function pageOf<T extends { _id: Types.ObjectId }, R>(
  rows: T[],
  limit: number,
  map: (row: T) => R,
) {
  return {
    items: rows.slice(0, limit).map(map),
    nextCursor: rows.length > limit ? String(rows[limit - 1]?._id) : null,
  };
}
const cursor = (after?: string) =>
  after ? { _id: { $lt: new Types.ObjectId(after) } } : {};
const normalize = (name: string) => name.normalize("NFKC").toLowerCase();
const prefix = (query: string) =>
  new RegExp("^" + query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

async function audit(
  access: Access,
  id: Types.ObjectId,
  event: string,
  session?: ClientSession,
) {
  return new HospitalAudit({
    hospitalId: access.tenant.hospitalId,
    actorId: access.tenant.userId,
    targetId: id,
    event,
    outcome: "SUCCESS",
    requestId: access.requestId,
    occurredAt: new Date(),
  }).save(session ? { session } : {});
}

async function write<T>(
  access: WriteAccess,
  action: (session: ClientSession) => Promise<T>,
) {
  return mongoose.connection.transaction(async (session) => {
    const { account, record } = access.auth;
    const user = await User.exists({
      _id: account._id,
      status: "ACTIVE",
      credentialVersion: account.credentialVersion,
    }).session(session);
    const current =
      user && (await resolveTenant(account, record.membershipId, session));
    if (
      !current ||
      !current.hospitalId.equals(access.tenant.hospitalId) ||
      !current.permissions.includes(access.permission)
    ) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Patient permissions are required.",
      );
    }
    return action(session);
  });
}

export async function directory(
  { hospitalId }: TenantContext,
  query: Page & { q?: string | undefined; status?: PatientStatus | undefined },
) {
  const limit = query.limit ?? 20;
  const result = await Patient.find({
    hospitalId,
    ...cursor(query.after),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          $or: [
            { searchName: prefix(normalize(query.q)) },
            { patientNumber: prefix(query.q.toUpperCase()) },
          ],
        }
      : {}),
  })
    .select(summaryFields)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  return pageOf(result, limit, summarize);
}

export async function profile(access: Access, id: Types.ObjectId) {
  const row = await Patient.findOne({
    _id: id,
    hospitalId: access.tenant.hospitalId,
  })
    .select(profileFields)
    .lean();
  if (!row) throw missing();
  await audit(access, id, "PATIENT_PROFILE_VIEWED");
  return {
    ...summarize(row),
    birthDate: row.birthDate,
    sex: row.sex,
    phone: row.phone,
    address: row.address,
    emergencyName: row.emergencyName,
    emergencyPhone: row.emergencyPhone,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function history(access: Access, id: Types.ObjectId, query: Page) {
  const hospitalId = access.tenant.hospitalId;
  if (!(await Patient.exists({ _id: id, hospitalId }))) throw missing();
  const limit = query.limit ?? 20;
  const rows = await PatientEvent.find({
    hospitalId,
    patientId: id,
    ...cursor(query.after),
  })
    .select("event fields status occurredAt")
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  await audit(access, id, "PATIENT_HISTORY_VIEWED");
  return pageOf(rows, limit, (row) => ({
    id: String(row._id),
    event: row.event,
    fields: row.fields,
    ...(row.status ? { status: row.status } : {}),
    occurredAt: row.occurredAt.toISOString(),
  }));
}

export async function register(
  access: WriteAccess,
  data: PatientInput,
  key: string,
) {
  const { hospitalId, userId } = access.tenant;
  const registrationKey = digest(String(userId) + ":" + key);
  const registrationDigest = digest(JSON.stringify(data));
  const replay = async (session: ClientSession | null = null) => {
    const row = await Patient.findOne({ hospitalId, registrationKey })
      .select(summaryFields + " +registrationDigest")
      .session(session)
      .lean();
    if (!row) return null;
    if (row.registrationDigest !== registrationDigest)
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This request key was already used with different details.",
      );
    return { replay: true, patient: summarize(row) };
  };
  try {
    return await write(access, async (session) => {
      const previous = await replay(session);
      if (previous) return previous;
      const row = await new Patient({
        ...data,
        hospitalId,
        searchName: normalize(data.fullName),
        patientNumber: "PT-" + randomBytes(7).toString("hex").toUpperCase(),
        registrationKey,
        registrationDigest,
      }).save({ session });
      await new PatientEvent({
        hospitalId,
        patientId: row._id,
        actorId: userId,
        event: "REGISTERED",
        occurredAt: new Date(),
      }).save({ session });
      await audit(access, row._id, "PATIENT_REGISTERED", session);
      return { replay: false, patient: summarize(row) };
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 11000) {
      const previous = await write(access, replay);
      if (previous) return previous;
      throw new HttpError(
        409,
        "PATIENT_NUMBER_CONFLICT",
        "Registration conflicted. Submit again.",
      );
    }
    throw error;
  }
}

type Change = { data: PatientInput } | { status: PatientStatus };
export function change(
  access: WriteAccess,
  id: Types.ObjectId,
  version: number,
  input: Change,
) {
  const { hospitalId, userId } = access.tenant;
  return write(access, async (session) => {
    const row = await Patient.findOne({ _id: id, hospitalId }).session(session);
    if (!row) throw missing();
    if (row.version !== version) throw stale();
    const status = "status" in input ? input.status : undefined;
    const data = "data" in input ? input.data : undefined;
    const fields = data
      ? (Object.keys(data) as (keyof PatientInput)[]).filter(
          (field) => row[field] !== data[field],
        )
      : [];
    if (!fields.length && (!status || status === row.status))
      return summarize(row);
    const changes = data
      ? { ...data, searchName: normalize(data.fullName) }
      : { status };
    const updated = await Patient.findOneAndUpdate(
      { _id: id, hospitalId, version },
      { $set: changes, $inc: { version: 1 } },
      { session, returnDocument: "after" },
    )
      .select(summaryFields)
      .lean();
    if (!updated) throw stale();
    const event = data ? "PROFILE_UPDATED" : "STATUS_CHANGED";
    await new PatientEvent({
      hospitalId,
      patientId: id,
      actorId: userId,
      event,
      fields,
      ...(status ? { status } : {}),
      occurredAt: new Date(),
    }).save({ session });
    await audit(access, id, "PATIENT_" + event, session);
    return summarize(updated);
  });
}
