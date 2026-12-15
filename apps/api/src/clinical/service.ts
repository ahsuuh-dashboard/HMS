import { Types, type ClientSession } from "mongoose";
import {
  clinicalNoteSchema,
  clinicalPrescriptionSchema,
  type ClinicalNoteInput,
  type ClinicalPrescriptionInput,
} from "@medaxis/validation";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import { validatePrescriptionProducts } from "../pharmacy/prescriptions.js";
import { Patient } from "../patients/models.js";
import { AppointmentRecord, DoctorProfile } from "../scheduling/models.js";
import { StaffProfile } from "../workforce/models.js";
import {
  ClinicalAttachment,
  ClinicalEntry,
  Encounter,
  type EntryRecord,
  type AttachmentRecord,
} from "./models.js";

type Page = { limit?: number | undefined; after?: string | undefined };
export const clinicalId = (id: string) => new Types.ObjectId(id);
const missing = () =>
  new HttpError(
    404,
    "CLINICAL_RECORD_NOT_FOUND",
    "The assigned clinical record was not found.",
  );
const conflict = (message: string) =>
  new HttpError(409, "CLINICAL_STATE_CONFLICT", message);
const duplicate = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === 11000;
const eligible = ["CHECKED_IN", "IN_PROGRESS", "COMPLETED"] as const;
function cursor(after?: string) {
  return after ? { _id: { $lt: clinicalId(after) } } : {};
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

async function assignedDoctor(
  access: TenantOperation,
  session: ClientSession | null = null,
) {
  const { hospitalId, membershipId } = access.tenant;
  const staff = await StaffProfile.findOne({
    hospitalId,
    membershipId,
    kind: "DOCTOR",
  })
    .select("displayName")
    .session(session)
    .lean();
  if (!staff)
    throw new HttpError(
      403,
      "CLINICAL_ASSIGNMENT_REQUIRED",
      "A qualified doctor assignment is required.",
    );
  const doctor = await DoctorProfile.findOne({ hospitalId, staffId: staff._id })
    .select("_id")
    .session(session)
    .lean();
  if (!doctor)
    throw new HttpError(
      403,
      "CLINICAL_ASSIGNMENT_REQUIRED",
      "A doctor profile is required.",
    );
  return { id: doctor._id, name: staff.displayName };
}

type Visit = {
  _id: Types.ObjectId;
  appointmentId: Types.ObjectId;
  patientId: Types.ObjectId;
  patientNumber: string;
  patientName: string;
  doctorName: string;
  startsAt: Date;
  openedAt: Date;
};
function visit(row: Visit) {
  return {
    id: String(row._id),
    appointmentId: String(row.appointmentId),
    patientId: String(row.patientId),
    patientName: row.patientName,
    patientNumber: row.patientNumber,
    doctorName: row.doctorName,
    startsAt: row.startsAt.toISOString(),
    openedAt: row.openedAt.toISOString(),
  };
}
function entry(row: EntryRecord & { _id: Types.ObjectId }) {
  const data = {
    id: String(row._id),
    predecessorId: row.predecessorId ? String(row.predecessorId) : null,
    authoredAt: row.authoredAt.toISOString(),
    authorName: row.authorName,
    signedAt: row.signedAt?.toISOString() ?? null,
    signerName: row.signerName ?? null,
    amendmentReason: row.amendmentReason ?? null,
    content: row.content,
  };
  return row.kind === "NOTE"
    ? { kind: "NOTE" as const, ...clinicalNoteSchema.parse(data) }
    : {
        kind: "PRESCRIPTION" as const,
        ...clinicalPrescriptionSchema.parse(data),
      };
}
export function attachment(
  row: Pick<AttachmentRecord, "name" | "mediaType" | "size" | "uploadedAt"> & {
    _id: Types.ObjectId;
  },
) {
  return {
    id: String(row._id),
    name: row.name,
    mediaType: row.mediaType,
    size: row.size,
    uploadedAt: row.uploadedAt.toISOString(),
  };
}
export async function requireVisit(
  access: TenantOperation,
  id: Types.ObjectId,
  session: ClientSession | null = null,
) {
  const doctor = await assignedDoctor(access, session);
  const filter = {
    _id: id,
    hospitalId: access.tenant.hospitalId,
    doctorId: doctor.id,
  };
  const row = session
    ? await Encounter.findOneAndUpdate(
        filter,
        { $inc: { revision: 1 } },
        { session, returnDocument: "after" },
      ).lean()
    : await Encounter.findOne(filter).lean();
  if (!row) throw missing();
  return { row, doctor };
}

export async function clinicalQueue(access: TenantOperation, query: Page) {
  const doctor = await assignedDoctor(access);
  const limit = query.limit ?? 20;
  const rows = await AppointmentRecord.find({
    hospitalId: access.tenant.hospitalId,
    doctorId: doctor.id,
    status: { $in: [...eligible] },
    ...cursor(query.after),
  })
    .select("patientNumber startsAt")
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  await auditTenant(access, doctor.id, "CLINICAL_QUEUE_VIEWED");
  return pageOf(rows, limit, (row) => ({
    appointmentId: String(row._id),
    patientNumber: row.patientNumber,
    startsAt: row.startsAt.toISOString(),
  }));
}
export async function clinicalVisits(
  access: TenantOperation,
  query: Page & { patientId?: string | undefined },
) {
  const doctor = await assignedDoctor(access);
  const limit = query.limit ?? 20;
  const rows = await Encounter.find({
    hospitalId: access.tenant.hospitalId,
    doctorId: doctor.id,
    ...cursor(query.after),
    ...(query.patientId ? { patientId: clinicalId(query.patientId) } : {}),
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  await auditTenant(access, doctor.id, "CLINICAL_VISIT_LIST_VIEWED");
  return pageOf(rows, limit, visit);
}
export async function openVisit(
  access: TenantOperation,
  appointmentId: Types.ObjectId,
) {
  const hospitalId = access.tenant.hospitalId;
  async function existing(doctorId: Types.ObjectId, session: ClientSession) {
    return Encounter.findOne({ hospitalId, appointmentId, doctorId })
      .session(session)
      .lean();
  }
  try {
    return await writeTenant(access, async (session) => {
      const doctor = await assignedDoctor(access, session);
      const previous = await existing(doctor.id, session);
      if (previous) return { created: false, visit: visit(previous) };
      const appt = await AppointmentRecord.findOne({
        _id: appointmentId,
        hospitalId,
        doctorId: doctor.id,
        status: { $in: [...eligible] },
      })
        .session(session)
        .lean();
      if (!appt) throw missing();
      const patient = await Patient.findOne({ _id: appt.patientId, hospitalId })
        .select("fullName")
        .session(session)
        .lean();
      if (!patient) throw missing();
      const row = await new Encounter({
        hospitalId,
        appointmentId,
        patientId: appt.patientId,
        doctorId: doctor.id,
        doctorName: doctor.name,
        patientName: patient.fullName,
        patientNumber: appt.patientNumber,
        startsAt: appt.startsAt,
        openedAt: new Date(),
      }).save({ session });
      await auditTenant(access, row._id, "CLINICAL_VISIT_OPENED", session);
      return { created: true, visit: visit(row) };
    });
  } catch (error) {
    if (!duplicate(error)) throw error;
    return writeTenant(access, async (session) => {
      const doctor = await assignedDoctor(access, session);
      const row = await existing(doctor.id, session);
      if (!row) throw missing();
      return { created: false, visit: visit(row) };
    });
  }
}

export async function visitDetail(
  access: TenantOperation,
  id: Types.ObjectId,
  query: { entriesAfter?: string | undefined; filesAfter?: string | undefined },
) {
  const { row } = await requireVisit(access, id);
  const filter = { hospitalId: access.tenant.hospitalId, encounterId: id };
  const limit = 20;
  const [entries, files] = await Promise.all([
    ClinicalEntry.find({ ...filter, ...cursor(query.entriesAfter) })
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean(),
    ClinicalAttachment.find({ ...filter, ...cursor(query.filesAfter) })
      .select("name size mediaType uploadedAt")
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean(),
  ]);
  await auditTenant(access, id, "CLINICAL_VISIT_VIEWED");
  const items = pageOf(entries, limit, entry);
  const attachments = pageOf(files, limit, attachment);
  return {
    ...visit(row),
    notes: items.items
      .filter((item) => item.kind === "NOTE")
      .map(({ kind: _, ...item }) => {
        void _;
        return item;
      }),
    prescriptions: items.items
      .filter((item) => item.kind === "PRESCRIPTION")
      .map(({ kind: _, ...item }) => {
        void _;
        return item;
      }),
    attachments: attachments.items,
    entriesNextCursor: items.nextCursor,
    attachmentsNextCursor: attachments.nextCursor,
  };
}
type Content =
  | { kind: "NOTE"; content: ClinicalNoteInput }
  | { kind: "PRESCRIPTION"; content: ClinicalPrescriptionInput };
export async function addEntry(
  access: TenantOperation,
  visitId: Types.ObjectId,
  input: Content,
  amendment?: { predecessorId: Types.ObjectId; reason: string },
) {
  try {
    return await writeTenant(access, async (session) => {
      const { doctor } = await requireVisit(access, visitId, session);
      const hospitalId = access.tenant.hospitalId;
      if (input.kind === "PRESCRIPTION")
        await validatePrescriptionProducts(hospitalId, input.content, session);
      if (amendment) {
        const previous = await ClinicalEntry.exists({
          _id: amendment.predecessorId,
          hospitalId,
          encounterId: visitId,
          kind: input.kind,
          authorId: access.tenant.userId,
          signedAt: { $exists: true },
        }).session(session);
        if (!previous) throw missing();
      }
      const row = await new ClinicalEntry({
        hospitalId,
        encounterId: visitId,
        authorId: access.tenant.userId,
        authorName: doctor.name,
        authoredAt: new Date(),
        ...input,
        ...(amendment
          ? {
              predecessorId: amendment.predecessorId,
              amendmentReason: amendment.reason,
            }
          : {}),
      }).save({ session });
      await auditTenant(
        access,
        row._id,
        "CLINICAL_" + input.kind + (amendment ? "_AMENDED" : "_CREATED"),
        session,
      );
      return entry(row);
    });
  } catch (error) {
    if (duplicate(error))
      throw conflict(
        "This revision already has an amendment. Continue from the newest revision.",
      );
    throw error;
  }
}
export function signEntry(
  access: TenantOperation,
  visitId: Types.ObjectId,
  id: Types.ObjectId,
) {
  return writeTenant(access, async (session) => {
    const { doctor } = await requireVisit(access, visitId, session);
    const filter = {
      _id: id,
      hospitalId: access.tenant.hospitalId,
      encounterId: visitId,
      authorId: access.tenant.userId,
    };
    const row = await ClinicalEntry.findOneAndUpdate(
      { ...filter, signedAt: { $exists: false } },
      {
        $set: {
          signedAt: new Date(),
          signerId: access.tenant.userId,
          signerName: doctor.name,
        },
      },
      { session, returnDocument: "after" },
    ).lean();
    if (!row) {
      if (await ClinicalEntry.exists(filter).session(session))
        throw conflict("This entry has already been signed.");
      throw missing();
    }
    await auditTenant(access, id, "CLINICAL_" + row.kind + "_SIGNED", session);
    return entry(row);
  });
}

export async function printPrescription(
  access: TenantOperation,
  visitId: Types.ObjectId,
  id: Types.ObjectId,
) {
  const { row: encounter } = await requireVisit(access, visitId);
  const filter = {
    hospitalId: access.tenant.hospitalId,
    encounterId: visitId,
    kind: "PRESCRIPTION" as const,
  };
  const row = await ClinicalEntry.findOne({
    ...filter,
    _id: id,
    signedAt: { $exists: true },
  }).lean();
  if (!row) throw missing();
  if (
    await ClinicalEntry.exists({
      ...filter,
      predecessorId: id,
      signedAt: { $exists: true },
    })
  ) {
    throw conflict(
      "This signed prescription was superseded. Open the latest signed revision.",
    );
  }
  const prescription = entry(row);
  await auditTenant(access, id, "CLINICAL_PRESCRIPTION_PRINTED");
  return { visit: visit(encounter), prescription };
}
