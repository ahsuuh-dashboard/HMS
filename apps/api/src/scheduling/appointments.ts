import type { ClientSession, Types } from "mongoose";
import type { AppointmentStatus, Booking } from "@medaxis/validation";
import { HttpError } from "../http-error.js";
import { digest } from "../auth/crypto.js";
import { Patient } from "../patients/models.js";
import {
  AppointmentEvent,
  AppointmentRecord,
  SlotReservation,
} from "./models.js";
import { activeDoctor } from "./doctors.js";
import {
  audit,
  duplicate,
  missing,
  oid,
  pageOf,
  paginate,
  write,
  type Page,
  type SchedulingAccess,
} from "./context.js";
import { isSlotAligned, scheduleCheck, slotsFor, utcDay } from "./slots.js";

type SlotInput = Omit<Booking, "patientId">;
type Record = {
  _id: Types.ObjectId;
  patientId: Types.ObjectId;
  patientNumber: string;
  doctorId: Types.ObjectId;
  doctorName: string;
  departmentId: Types.ObjectId;
  departmentName: string;
  startsAt: Date;
  durationMinutes: number;
  status: AppointmentStatus;
  version: number;
};
const conflict = () =>
  new HttpError(
    409,
    "SLOT_UNAVAILABLE",
    "The doctor or patient already has a reservation during that time.",
  );
const stale = () =>
  new HttpError(
    409,
    "APPOINTMENT_VERSION_CONFLICT",
    "The appointment changed. Reload it and try again.",
  );
const transitions: {
  [Key in AppointmentStatus]: readonly AppointmentStatus[];
} = {
  SCHEDULED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

function response(row: Record) {
  return {
    id: String(row._id),
    patientId: String(row.patientId),
    patientNumber: row.patientNumber,
    doctorId: String(row.doctorId),
    doctorName: row.doctorName,
    departmentId: String(row.departmentId),
    departmentName: row.departmentName,
    startsAt: row.startsAt.toISOString(),
    durationMinutes: row.durationMinutes,
    status: row.status,
    version: row.version,
  };
}

async function recordEvent(
  access: SchedulingAccess,
  row: Record,
  event: "BOOKED" | "RESCHEDULED" | "STATUS_CHANGED",
  session: ClientSession,
) {
  await new AppointmentEvent({
    hospitalId: access.tenant.hospitalId,
    appointmentId: row._id,
    actorId: access.tenant.userId,
    event,
    status: row.status,
    startsAt: row.startsAt,
    occurredAt: new Date(),
  }).save({ session });
  await audit(access, row._id, "APPOINTMENT_" + event, session);
}
async function schedule(
  hospitalId: Types.ObjectId,
  input: SlotInput,
  session: ClientSession,
) {
  const startsAt = new Date(input.startsAt);
  if (!isSlotAligned(startsAt) || startsAt.getTime() <= Date.now()) {
    throw new HttpError(
      422,
      "INVALID_APPOINTMENT_TIME",
      "Choose a future time aligned to a 15-minute slot.",
    );
  }
  const doctorId = oid(input.doctorId);
  const departmentId = oid(input.departmentId);
  const doctor = await activeDoctor(
    hospitalId,
    doctorId,
    departmentId,
    session,
  );
  const times = slotsFor(startsAt, input.durationMinutes);
  if (!times.every(scheduleCheck(doctor.timeZone, doctor.hours))) {
    throw new HttpError(
      409,
      "OUTSIDE_WORKING_HOURS",
      "The requested appointment is outside the doctor's working hours.",
    );
  }
  return {
    times,
    fields: {
      startsAt,
      doctorId,
      departmentId,
      durationMinutes: input.durationMinutes,
      doctorName: doctor.doctorName,
      departmentName: doctor.departmentName,
    },
  };
}
async function reserve(
  hospitalId: Types.ObjectId,
  row: Record,
  times: Date[],
  session: ClientSession,
) {
  await SlotReservation.insertMany(
    times.map((startsAt) => ({
      hospitalId,
      doctorId: row.doctorId,
      patientId: row.patientId,
      appointmentId: row._id,
      startsAt,
    })),
    { session },
  );
}

export async function appointments(
  { tenant }: SchedulingAccess,
  query: Page & {
    date?: string | undefined;
    doctorId?: string | undefined;
    status?: AppointmentStatus | undefined;
  },
) {
  const { limit, filter } = paginate(query);
  const day = query.date ? utcDay(query.date) : null;
  const rows = await AppointmentRecord.find({
    hospitalId: tenant.hospitalId,
    ...filter,
    ...(day ? { startsAt: { $gte: day.start, $lt: day.end } } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.doctorId ? { doctorId: oid(query.doctorId) } : {}),
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  return pageOf(rows, limit, response);
}
export async function appointment(
  access: SchedulingAccess,
  id: Types.ObjectId,
) {
  const row = await AppointmentRecord.findOne({
    hospitalId: access.tenant.hospitalId,
    _id: id,
  }).lean();
  if (!row) throw missing();
  await audit(access, id, "APPOINTMENT_VIEWED");
  return response(row);
}
export async function appointmentHistory(
  access: SchedulingAccess,
  id: Types.ObjectId,
  query: Page,
) {
  const hospitalId = access.tenant.hospitalId;
  if (!(await AppointmentRecord.exists({ hospitalId, _id: id })))
    throw missing();
  const { limit, filter } = paginate(query);
  const rows = await AppointmentEvent.find({
    hospitalId,
    appointmentId: id,
    ...filter,
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  await audit(access, id, "APPOINTMENT_HISTORY_VIEWED");
  return pageOf(rows, limit, (row) => ({
    id: String(row._id),
    event: row.event,
    status: row.status,
    startsAt: row.startsAt.toISOString(),
    occurredAt: row.occurredAt.toISOString(),
  }));
}
export async function book(
  access: SchedulingAccess,
  input: Booking,
  key: string,
) {
  const { hospitalId, userId } = access.tenant;
  const requestKey = digest(String(userId) + ":" + key);
  const requestDigest = digest(JSON.stringify(input));
  async function replay(session: ClientSession) {
    const row = await AppointmentRecord.findOne({ hospitalId, requestKey })
      .select("+requestDigest")
      .session(session)
      .lean();
    if (!row) return null;
    if (row.requestDigest !== requestDigest)
      throw new HttpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This request key was already used with different details.",
      );
    return { replay: true, item: response(row) };
  }
  try {
    return await write(access, async (session) => {
      const previous = await replay(session);
      if (previous) return previous;
      const patient = await Patient.findOne({
        _id: oid(input.patientId),
        hospitalId,
        status: "ACTIVE",
      })
        .select("patientNumber")
        .session(session)
        .lean();
      if (!patient) throw missing();
      const { times, fields } = await schedule(hospitalId, input, session);
      const row = await new AppointmentRecord({
        hospitalId,
        patientId: patient._id,
        patientNumber: patient.patientNumber,
        ...fields,
        status: "SCHEDULED",
        requestKey,
        requestDigest,
      }).save({ session });
      await reserve(hospitalId, row, times, session);
      await recordEvent(access, row, "BOOKED", session);
      return { replay: false, item: response(row) };
    });
  } catch (error) {
    if (!duplicate(error)) throw error;
    const previous = await write(access, replay);
    if (previous) return previous;
    throw conflict();
  }
}

export async function reschedule(
  access: SchedulingAccess,
  id: Types.ObjectId,
  input: SlotInput,
  version: number,
) {
  const hospitalId = access.tenant.hospitalId;
  try {
    return await write(access, async (session) => {
      const row = await AppointmentRecord.findOne({
        hospitalId,
        _id: id,
      }).session(session);
      if (!row) throw missing();
      if (row.version !== version) throw stale();
      if (row.status !== "SCHEDULED" && row.status !== "CONFIRMED") {
        throw new HttpError(
          409,
          "INVALID_TRANSITION",
          "Only scheduled or confirmed appointments can be rescheduled.",
        );
      }
      if (
        !(await Patient.exists({
          hospitalId,
          _id: row.patientId,
          status: "ACTIVE",
        }).session(session))
      )
        throw missing();
      const { times, fields } = await schedule(hospitalId, input, session);
      const old = await SlotReservation.find({ hospitalId, appointmentId: id })
        .session(session)
        .lean();
      const keep = new Set(times.map((slot) => slot.getTime()));
      const alreadyReserved = new Set(
        old.map(({ startsAt }) => startsAt.getTime()),
      );
      for (const slot of old) {
        if (!keep.has(slot.startsAt.getTime())) {
          await SlotReservation.deleteOne(
            { hospitalId, appointmentId: id, _id: slot._id },
            { session },
          );
        } else if (!slot.doctorId.equals(fields.doctorId)) {
          await SlotReservation.updateOne(
            { hospitalId, appointmentId: id, _id: slot._id },
            { $set: { doctorId: fields.doctorId } },
            { session },
          );
        }
      }
      row.set({ ...fields, status: "SCHEDULED", version: version + 1 });
      await row.save({ session });
      const extra = times.filter(
        (slot) => !alreadyReserved.has(slot.getTime()),
      );
      if (extra.length) await reserve(hospitalId, row, extra, session);
      await recordEvent(access, row, "RESCHEDULED", session);
      return response(row);
    });
  } catch (error) {
    if (duplicate(error)) throw conflict();
    throw error;
  }
}

export function transition(
  access: SchedulingAccess,
  id: Types.ObjectId,
  status: AppointmentStatus,
  version: number,
) {
  const hospitalId = access.tenant.hospitalId;
  return write(access, async (session) => {
    const row = await AppointmentRecord.findOne({
      hospitalId,
      _id: id,
    }).session(session);
    if (!row) throw missing();
    if (row.version !== version) throw stale();
    if (
      !transitions[row.status].includes(status) ||
      (status === "NO_SHOW" && row.startsAt.getTime() > Date.now())
    ) {
      throw new HttpError(
        409,
        "INVALID_TRANSITION",
        "This status change is unavailable for the appointment.",
      );
    }
    row.set({ status, version: version + 1 });
    await row.save({ session });
    if (status === "CANCELLED" || status === "NO_SHOW") {
      await SlotReservation.deleteMany(
        { hospitalId, appointmentId: id },
        { session },
      );
    }
    await recordEvent(access, row, "STATUS_CHANGED", session);
    return response(row);
  });
}
