import { Types, type ClientSession, type QueryFilter } from "mongoose";
import { z } from "zod";
import {
  labGrants,
  labQuery,
  type LabPermission,
  type LabTestInput,
} from "@medaxis/validation";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { Membership, User } from "../auth/models.js";
import { Encounter } from "../clinical/models.js";
import { HttpError } from "../http-error.js";
import { DoctorProfile } from "../scheduling/models.js";
import { StaffProfile } from "../workforce/models.js";
import { LabAccess, LabOrder, LabTest, type Order } from "./models.js";
import { generateReport } from "./report.js";

export const oid = (id: string) => new Types.ObjectId(id);
const pageSize = 25;
const missing = () =>
  new HttpError(
    404,
    "LAB_NOT_FOUND",
    "The requested laboratory record is unavailable.",
  );
const denied = () =>
  new HttpError(
    403,
    "LAB_ACCESS_REQUIRED",
    "A matching laboratory assignment is required.",
  );
const conflict = () =>
  new HttpError(
    409,
    "LAB_CONFLICT",
    "This record has changed or the action is unavailable at this stage. Refresh and try again.",
  );
const duplicate = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === 11000;

function writeLab<T>(
  access: TenantOperation,
  action: (session: ClientSession) => Promise<T>,
) {
  return writeTenant(access, async (session) => {
    const { hospitalId, membershipId, userId } = access.tenant;
    const grant = await LabAccess.updateOne(
      { hospitalId, membershipId, userId, permissions: access.permission },
      { $inc: { useVersion: 1 } },
      { session },
    );
    if (!grant.matchedCount) throw denied();
    return action(session);
  });
}

function page<T extends { _id: Types.ObjectId }, R>(
  rows: T[],
  format: (row: T) => R,
) {
  return {
    items: rows.slice(0, pageSize).map(format),
    nextCursor:
      rows.length > pageSize
        ? (rows[pageSize - 1]?._id.toString() ?? null)
        : null,
  };
}
function cursor(after?: string) {
  return after ? { _id: { $lt: oid(after) } } : {};
}
function definition(test: LabTestInput): LabTestInput {
  const { code, name, specimen, unit, referenceRange } = test;
  return { code, name, specimen, unit, referenceRange };
}
function serialize(row: Order, showResult: boolean) {
  return {
    id: String(row._id),
    encounterId: String(row.encounterId),
    patientName: row.patientName,
    patientNumber: row.patientNumber,
    stage: row.stage,
    version: row.version,
    test: definition(row.test),
    requestedAt: row.requestedAt.toISOString(),
    technicianId: row.technicianId?.toString(),
    finalizedAt: row.finalizedAt?.toISOString(),
    accession: row.accession,
    collectedAt: row.collectedAt?.toISOString(),
    result: showResult ? row.result : undefined,
  };
}

async function doctorId(
  access: TenantOperation,
  session: ClientSession | null = null,
) {
  const { hospitalId, membershipId } = access.tenant;
  const staff = await StaffProfile.findOne({
    hospitalId,
    membershipId,
    kind: "DOCTOR",
  })
    .select("_id")
    .session(session)
    .lean();
  const doctor =
    staff &&
    (await DoctorProfile.findOne({ hospitalId, staffId: staff._id })
      .select("_id")
      .session(session)
      .lean());
  if (!doctor) throw denied();
  return doctor._id;
}

async function readScope(access: TenantOperation): Promise<QueryFilter<Order>> {
  const { hospitalId, membershipId, userId } = access.tenant;
  switch (access.permission as LabPermission) {
    case "lab.patient": {
      const link = await LabAccess.findOne({
        hospitalId,
        membershipId,
        userId,
        permissions: "lab.patient",
      })
        .select("patientId")
        .lean();
      if (!link?.patientId) throw denied();
      return { hospitalId, patientId: link.patientId, stage: "FINALIZED" };
    }
    case "lab.doctor":
      return { hospitalId, doctorId: await doctorId(access) };
    case "lab.technician":
      return { hospitalId, technicianId: membershipId };
    case "lab.coordinate":
    case "lab.verify":
      return { hospitalId };
    default:
      throw denied();
  }
}
const resultVisibility = (access: TenantOperation, row: Order) =>
  access.permission === "lab.verify" ||
  access.permission === "lab.technician" ||
  ((access.permission === "lab.doctor" ||
    access.permission === "lab.patient") &&
    row.stage === "FINALIZED");

export async function listOrders(
  access: TenantOperation,
  query: z.infer<typeof labQuery>,
) {
  const scope = await readScope(access);
  const rows = await LabOrder.find({
    $and: [
      scope,
      cursor(query.after),
      ...(query.patientId ? [{ patientId: oid(query.patientId) }] : []),
      ...(query.stage ? [{ stage: query.stage }] : []),
    ],
  })
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .lean();
  if (rows.length)
    await auditTenant(access, access.tenant.membershipId, "LAB_HISTORY_VIEWED");
  return page(rows, (row) => serialize(row, resultVisibility(access, row)));
}

export async function report(access: TenantOperation, id: Types.ObjectId) {
  const row = await LabOrder.findOne({
    ...(await readScope(access)),
    _id: id,
    stage: "FINALIZED",
  }).lean();
  if (
    !row ||
    !["lab.doctor", "lab.patient", "lab.verify"].includes(access.permission)
  )
    throw missing();
  const bytes = await generateReport({
    ...row,
    hospitalName: row.reportHospitalName ?? access.tenant.name,
  });
  await auditTenant(access, id, "LAB_REPORT_DOWNLOADED");
  return bytes;
}

export async function catalog(access: TenantOperation, after?: string) {
  const rows = await LabTest.find({
    hospitalId: access.tenant.hospitalId,
    ...cursor(after),
    ...(access.permission === "lab.catalog" ? {} : { active: true }),
  })
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .lean();
  return page(rows, (row) => ({
    ...definition(row.definition),
    id: String(row._id),
    active: row.active,
  }));
}
export async function encounters(access: TenantOperation, after?: string) {
  const rows = await Encounter.find({
    hospitalId: access.tenant.hospitalId,
    doctorId: await doctorId(access),
    ...cursor(after),
  })
    .select("patientId patientName patientNumber openedAt")
    .sort({ _id: -1 })
    .limit(pageSize + 1)
    .lean();
  if (rows.length)
    await auditTenant(
      access,
      access.tenant.membershipId,
      "LAB_ENCOUNTERS_VIEWED",
    );
  return page(rows, (row) => ({
    id: String(row._id),
    patientId: String(row.patientId),
    name: row.patientName,
    number: row.patientNumber,
    openedAt: row.openedAt.toISOString(),
  }));
}
export async function addTest(access: TenantOperation, input: LabTestInput) {
  try {
    return await writeLab(access, async (session) => {
      const test = await new LabTest({
        hospitalId: access.tenant.hospitalId,
        definition: input,
      }).save({ session });
      await auditTenant(access, test._id, "LAB_TEST_CREATED", session);
      return {
        ...definition(test.definition),
        id: String(test._id),
        active: true,
      };
    });
  } catch (error) {
    if (duplicate(error))
      throw new HttpError(
        409,
        "LAB_TEST_CODE_EXISTS",
        "This test code is already in the catalog.",
      );
    throw error;
  }
}
export function setTestStatus(
  access: TenantOperation,
  id: Types.ObjectId,
  active: boolean,
) {
  return writeLab(access, async (session) => {
    const test = await LabTest.findOneAndUpdate(
      { _id: id, hospitalId: access.tenant.hospitalId },
      { $set: { active } },
      { session, returnDocument: "after" },
    );
    if (!test) throw missing();
    await auditTenant(
      access,
      id,
      active ? "LAB_TEST_ACTIVATED" : "LAB_TEST_RETIRED",
      session,
    );
    return { ...definition(test.definition), id: String(id), active };
  });
}

export async function placeOrder(
  access: TenantOperation,
  input: { encounterId: string; testId: string; requestKey: string },
) {
  const { hospitalId, membershipId } = access.tenant;
  const encounterId = oid(input.encounterId),
    testId = oid(input.testId);
  const key = {
    hospitalId,
    requesterId: membershipId,
    requestKey: String(oid(input.requestKey)),
  };
  async function place() {
    return writeLab(access, async (session) => {
      const doctor = await doctorId(access, session);
      const visit = await Encounter.findOne({
        _id: encounterId,
        hospitalId,
        doctorId: doctor,
      })
        .session(session)
        .lean();
      if (!visit) throw missing();
      const previous = await LabOrder.findOne(key).session(session).lean();
      if (previous) {
        if (
          !previous.testId.equals(testId) ||
          !previous.encounterId.equals(encounterId)
        )
          throw conflict();
        return serialize(previous, previous.stage === "FINALIZED");
      }
      const test = await LabTest.findOneAndUpdate(
        { _id: testId, hospitalId, active: true },
        { $inc: { orderVersion: 1 } },
        { session },
      ).lean();
      if (!test) throw missing();
      const row = await new LabOrder({
        ...key,
        doctorId: doctor,
        encounterId,
        testId,
        test: definition(test.definition),
        patientId: visit.patientId,
        patientName: visit.patientName,
        patientNumber: visit.patientNumber,
        requestedAt: new Date(),
        stage: "REQUESTED",
        version: 0,
      }).save({ session });
      await auditTenant(access, row._id, "LAB_TEST_REQUESTED", session);
      return serialize(row, false);
    });
  }
  try {
    return await place();
  } catch (error) {
    if (duplicate(error)) return place();
    throw error;
  }
}

async function activeTechnician(
  hospitalId: Types.ObjectId,
  membershipId: Types.ObjectId,
  session: ClientSession,
) {
  const membership = await Membership.findOne({
    _id: membershipId,
    hospitalId,
    status: "ACTIVE",
  })
    .select("userId")
    .session(session)
    .lean();
  if (!membership) return false;
  const grant = await LabAccess.exists({
    hospitalId,
    membershipId,
    userId: membership.userId,
    permissions: labGrants.technician[0],
  }).session(session);
  const staff = await StaffProfile.exists({
    hospitalId,
    membershipId,
    kind: "STAFF",
  }).session(session);
  return Boolean(
    grant &&
    staff &&
    (await User.exists({ _id: membership.userId, status: "ACTIVE" }).session(
      session,
    )),
  );
}

export async function technicians(access: TenantOperation, after?: string) {
  const { hospitalId } = access.tenant;
  const rows = await LabAccess.aggregate<{
    _id: Types.ObjectId;
    membershipId: Types.ObjectId;
    name: string;
  }>([
    { $match: { hospitalId, permissions: "lab.technician", ...cursor(after) } },
    {
      $lookup: {
        from: Membership.collection.name,
        localField: "membershipId",
        foreignField: "_id",
        pipeline: [{ $match: { hospitalId, status: "ACTIVE" } }],
        as: "membership",
      },
    },
    { $unwind: "$membership" },
    { $match: { $expr: { $eq: ["$membership.userId", "$userId"] } } },
    {
      $lookup: {
        from: User.collection.name,
        localField: "userId",
        foreignField: "_id",
        pipeline: [{ $match: { status: "ACTIVE" } }],
        as: "account",
      },
    },
    { $unwind: "$account" },
    {
      $lookup: {
        from: StaffProfile.collection.name,
        localField: "membershipId",
        foreignField: "membershipId",
        pipeline: [{ $match: { hospitalId, kind: "STAFF" } }],
        as: "staff",
      },
    },
    { $unwind: "$staff" },
    { $sort: { _id: -1 } },
    { $limit: pageSize + 1 },
    { $project: { membershipId: 1, name: "$staff.displayName" } },
  ]);
  return page(rows, (row) => ({
    id: String(row.membershipId),
    name: row.name,
  }));
}

type Action =
  | { kind: "verify" | "finalize"; version: number }
  | { kind: "collect"; version: number; accession: string }
  | { kind: "assign"; version: number; membershipId: string }
  | { kind: "result"; version: number; result: string };

export async function transition(
  access: TenantOperation,
  id: Types.ObjectId,
  action: Action,
) {
  try {
    return await writeLab(access, async (session) => {
      const { hospitalId, membershipId, userId } = access.tenant;
      const filter = {
        _id: id,
        hospitalId,
        ...(action.kind === "result" ? { technicianId: membershipId } : {}),
      };
      const row = await LabOrder.findOne(filter).session(session).lean();
      if (!row) throw missing();
      if (row.version !== action.version) throw conflict();
      const now = new Date();
      let patch: Partial<Order>;
      switch (action.kind) {
        case "collect":
          if (row.stage !== "REQUESTED") throw conflict();
          patch = {
            stage: "COLLECTED",
            accession: action.accession,
            collectedAt: now,
            collectorId: userId,
          };
          break;
        case "assign": {
          if (row.stage !== "COLLECTED" && row.stage !== "IN_TESTING")
            throw conflict();
          const target = oid(action.membershipId);
          if (!(await activeTechnician(hospitalId, target, session)))
            throw denied();
          patch = { stage: "IN_TESTING", technicianId: target };
          break;
        }
        case "result":
          if (row.stage !== "IN_TESTING" && row.stage !== "RESULT_ENTERED")
            throw conflict();
          if (!(await activeTechnician(hospitalId, membershipId, session)))
            throw denied();
          patch = {
            stage: "RESULT_ENTERED",
            result: action.result,
            resultAuthorId: userId,
            resultedAt: now,
          };
          break;
        case "verify":
          if (
            row.stage !== "RESULT_ENTERED" ||
            !row.resultAuthorId ||
            row.resultAuthorId.equals(userId)
          )
            throw conflict();
          patch = { stage: "VERIFIED", verifierId: userId, verifiedAt: now };
          break;
        case "finalize":
          if (
            row.stage !== "VERIFIED" ||
            !row.resultAuthorId ||
            row.resultAuthorId.equals(userId)
          )
            throw conflict();
          patch = {
            stage: "FINALIZED",
            finalizedAt: now,
            finalizerId: userId,
            reportHospitalName: access.tenant.name,
          };
          break;
      }
      const updated = await LabOrder.findOneAndUpdate(
        { ...filter, version: action.version },
        { $set: patch, $inc: { version: 1 } },
        { session, returnDocument: "after" },
      ).lean();
      if (!updated) throw conflict();
      await auditTenant(
        access,
        id,
        "LAB_" + action.kind.toUpperCase(),
        session,
      );
      return serialize(updated, resultVisibility(access, updated));
    });
  } catch (error) {
    if (action.kind === "collect" && duplicate(error))
      throw new HttpError(
        409,
        "LAB_ACCESSION_EXISTS",
        "This specimen accession is already in use.",
      );
    throw error;
  }
}
