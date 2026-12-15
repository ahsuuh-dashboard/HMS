import { createHash } from "node:crypto";
import { Types, type ClientSession, type InferSchemaType } from "mongoose";
import { nursingPermissions, type vitalsInput } from "@medaxis/validation";
import type { z } from "zod";
import { Membership, Role, RolePermission, User } from "../auth/models.js";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { Encounter } from "../clinical/models.js";
import { requireVisit } from "../clinical/service.js";
import { HttpError } from "../http-error.js";
import { StaffProfile } from "../workforce/models.js";
import { CareAssignment, VitalObservation } from "./models.js";

const size = 25;
const missing = () =>
  new HttpError(
    404,
    "CARE_NOT_FOUND",
    "This visit or care assignment is unavailable.",
  );
const conflict = () =>
  new HttpError(
    409,
    "VITALS_CONFLICT",
    "This request key was already used for a different observation.",
  );
const cursor = (after?: string) =>
  after ? { _id: { $lt: new Types.ObjectId(after) } } : {};
function page<T extends { _id: Types.ObjectId }, R>(
  rows: T[],
  format: (row: T) => R,
) {
  return {
    items: rows.slice(0, size).map(format),
    nextCursor:
      rows.length > size ? (rows[size - 1]?._id.toString() ?? null) : null,
  };
}
type Vital = InferSchemaType<typeof VitalObservation.schema> & {
  _id: Types.ObjectId;
};
function vital(row: Vital) {
  const value = row.values;
  return {
    id: String(row._id),
    recorder: row.recorder,
    recordedAt: row.recordedAt.toISOString(),
    values: {
      temperatureC: value.temperatureC ?? undefined,
      pulseBpm: value.pulseBpm ?? undefined,
      respiratoryRate: value.respiratoryRate ?? undefined,
      oxygenPercent: value.oxygenPercent ?? undefined,
      systolicMmHg: value.systolicMmHg ?? undefined,
      diastolicMmHg: value.diastolicMmHg ?? undefined,
    },
  };
}
async function nurseStaff(
  hospitalId: Types.ObjectId,
  membershipId: Types.ObjectId,
  session: ClientSession | null = null,
) {
  const member = await Membership.findOne({
    hospitalId,
    _id: membershipId,
    status: "ACTIVE",
  })
    .session(session)
    .lean();
  if (!member) return null;
  if (
    !(await User.exists({
      _id: member.userId,
      accountType: "HOSPITAL_USER",
      status: "ACTIVE",
    }).session(session))
  )
    return null;
  if (!(await Role.exists({ hospitalId, _id: member.roleId }).session(session)))
    return null;
  const grants = await RolePermission.find({
    hospitalId,
    roleId: member.roleId,
    permission: { $in: [...nursingPermissions] },
  })
    .select("permission")
    .session(session)
    .lean();
  if (
    !nursingPermissions.every((permission) =>
      grants.some((row) => row.permission === permission),
    )
  )
    return null;
  return StaffProfile.findOne({ hospitalId, membershipId, kind: "STAFF" })
    .select("displayName")
    .session(session)
    .lean();
}

export async function nurses(
  access: TenantOperation,
  id: Types.ObjectId,
  after?: string,
  assigned = false,
) {
  await requireVisit(access, id);
  const { hospitalId } = access.tenant;
  const rows = await StaffProfile.aggregate<{
    _id: Types.ObjectId;
    membershipId: Types.ObjectId;
    displayName: string;
  }>([
    { $match: { hospitalId, kind: "STAFF", ...cursor(after) } },
    {
      $lookup: {
        from: Membership.collection.name,
        localField: "membershipId",
        foreignField: "_id",
        pipeline: [
          { $match: { hospitalId, status: "ACTIVE" } },
          { $project: { roleId: 1, userId: 1 } },
        ],
        as: "member",
      },
    },
    { $unwind: "$member" },
    {
      $lookup: {
        from: RolePermission.collection.name,
        localField: "member.roleId",
        foreignField: "roleId",
        pipeline: [
          {
            $match: {
              hospitalId,
              permission: { $in: [...nursingPermissions] },
            },
          },
          { $project: { permission: 1 } },
        ],
        as: "grants",
      },
    },
    { $match: { "grants.permission": { $all: [...nursingPermissions] } } },
    {
      $lookup: {
        from: User.collection.name,
        localField: "member.userId",
        foreignField: "_id",
        pipeline: [
          { $match: { status: "ACTIVE", accountType: "HOSPITAL_USER" } },
          { $project: { _id: 1 } },
        ],
        as: "user",
      },
    },
    { $match: { "user.0": { $exists: true } } },
    ...(assigned
      ? [
          {
            $lookup: {
              from: CareAssignment.collection.name,
              localField: "membershipId",
              foreignField: "membershipId",
              pipeline: [
                { $match: { hospitalId, encounterId: id, active: true } },
                { $project: { _id: 1 } },
              ],
              as: "assignment",
            },
          },
          { $match: { "assignment.0": { $exists: true } } },
        ]
      : []),
    { $sort: { _id: -1 } },
    { $limit: size + 1 },
    { $project: { membershipId: 1, displayName: 1 } },
  ]);
  await auditTenant(access, id, "CARE_ASSIGNMENTS_VIEWED");
  return page(rows, (row) => ({
    id: String(row.membershipId),
    name: row.displayName,
  }));
}
export function assign(
  access: TenantOperation,
  id: Types.ObjectId,
  member: Types.ObjectId,
  active: boolean,
) {
  return writeTenant(access, async (session) => {
    await requireVisit(access, id, session);
    const { hospitalId } = access.tenant;
    const filter = { hospitalId, encounterId: id, membershipId: member };
    if (active && !(await nurseStaff(hospitalId, member, session)))
      throw missing();
    await CareAssignment.updateOne(
      filter,
      { $set: { active }, $inc: { revision: 1 } },
      { session, upsert: active },
    );
    await auditTenant(
      access,
      id,
      active ? "CARE_NURSE_ASSIGNED" : "CARE_NURSE_REMOVED",
      session,
    );
  });
}
export async function queue(access: TenantOperation, after?: string) {
  const { hospitalId, membershipId } = access.tenant;
  if (!(await nurseStaff(hospitalId, membershipId))) throw missing();
  const rows = await CareAssignment.aggregate<{
    _id: Types.ObjectId;
    visit: {
      _id: Types.ObjectId;
      patientName: string;
      patientNumber: string;
      startsAt: Date;
    };
  }>([
    { $match: { hospitalId, membershipId, active: true, ...cursor(after) } },
    { $sort: { _id: -1 } },
    {
      $lookup: {
        from: Encounter.collection.name,
        localField: "encounterId",
        foreignField: "_id",
        pipeline: [
          { $match: { hospitalId } },
          { $project: { patientName: 1, patientNumber: 1, startsAt: 1 } },
        ],
        as: "visit",
      },
    },
    { $unwind: "$visit" },
    { $limit: size + 1 },
    { $project: { visit: 1 } },
  ]);
  await auditTenant(access, membershipId, "CARE_QUEUE_VIEWED");
  return page(rows, ({ visit }) => ({
    id: String(visit._id),
    patientName: visit.patientName,
    patientNumber: visit.patientNumber,
    startsAt: visit.startsAt.toISOString(),
  }));
}
async function requireAssignment(
  access: TenantOperation,
  id: Types.ObjectId,
  session?: ClientSession,
) {
  const { hospitalId, membershipId } = access.tenant;
  const filter = { hospitalId, membershipId, encounterId: id, active: true };
  const assignment = session
    ? await CareAssignment.findOneAndUpdate(
        filter,
        { $inc: { revision: 1 } },
        { session },
      )
        .select("_id")
        .lean()
    : await CareAssignment.exists(filter);
  if (!assignment) throw missing();
  const staff = await nurseStaff(hospitalId, membershipId, session);
  if (
    !staff ||
    !(await Encounter.exists({ hospitalId, _id: id }).session(session ?? null))
  )
    throw missing();
  return staff;
}
export async function observations(
  access: TenantOperation,
  id: Types.ObjectId,
  after?: string,
  doctor = false,
) {
  if (doctor) await requireVisit(access, id);
  else await requireAssignment(access, id);
  const rows = await VitalObservation.find({
    hospitalId: access.tenant.hospitalId,
    encounterId: id,
    ...cursor(after),
  })
    .sort({ _id: -1 })
    .limit(size + 1)
    .lean();
  await auditTenant(access, id, "CARE_VITALS_VIEWED");
  return page(rows, vital);
}
export function record(
  access: TenantOperation,
  id: Types.ObjectId,
  input: z.infer<typeof vitalsInput>,
) {
  const { hospitalId, membershipId, userId: actorId } = access.tenant;
  const { key, ...values } = input;
  const filter = { hospitalId, membershipId, key: key.toLowerCase() };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ id, values }))
    .digest("hex");
  const commit = () =>
    writeTenant(access, async (session) => {
      const staff = await requireAssignment(access, id, session);
      const prior = await VitalObservation.findOne(filter)
        .session(session)
        .lean();
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw conflict();
        return vital(prior);
      }
      const saved = await new VitalObservation({
        ...filter,
        actorId,
        encounterId: id,
        fingerprint,
        values,
        recorder: staff.displayName,
        recordedAt: new Date(),
      }).save({ session });
      await auditTenant(access, saved._id, "CARE_VITALS_RECORDED", session);
      return vital(saved);
    });
  return commit().catch((error: unknown) => {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    )
      return commit();
    throw error;
  });
}
