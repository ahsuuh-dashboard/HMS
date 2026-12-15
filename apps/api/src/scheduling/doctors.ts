import type { ClientSession, Types } from "mongoose";
import type { z } from "zod";
import type {
  doctorInput,
  doctorScheduleInput,
  createDoctorInput,
} from "@medaxis/validation";
import { Membership } from "../auth/models.js";
import { HospitalSettings } from "../hospitals/models.js";
import { Department, StaffProfile } from "../workforce/models.js";
import { HttpError } from "../http-error.js";
import { DoctorProfile, SlotReservation } from "./models.js";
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
import { scheduleCheck, slotsFor, utcDay } from "./slots.js";

type Profile = {
  _id: Types.ObjectId;
  staffId: Types.ObjectId;
  specialization: string;
  qualifications: string[];
  hours: { weekday: number; startMinute: number; endMinute: number }[];
};
type DoctorStatus = "ACTIVE" | "SUSPENDED" | "INVITED";
async function describe(hospitalId: Types.ObjectId, profiles: Profile[]) {
  const staff = await StaffProfile.find({
    hospitalId,
    _id: { $in: profiles.map(({ staffId }) => staffId) },
  })
    .select("displayName departmentId membershipId kind")
    .lean();
  const [members, departments] = await Promise.all([
    Membership.find({
      hospitalId,
      _id: { $in: staff.map(({ membershipId }) => membershipId) },
    })
      .select("status")
      .lean(),
    Department.find({
      hospitalId,
      _id: {
        $in: staff.flatMap(({ departmentId }) =>
          departmentId ? [departmentId] : [],
        ),
      },
    })
      .select("name")
      .lean(),
  ]);
  const byStaff = new Map(staff.map((row) => [String(row._id), row]));
  const status = new Map(members.map((row) => [String(row._id), row.status]));
  const names = new Map(departments.map((row) => [String(row._id), row.name]));
  return profiles.map((row) => {
    const employee = byStaff.get(String(row.staffId));
    const departmentName = names.get(String(employee?.departmentId));
    const employeeStatus: DoctorStatus =
      employee?.kind === "DOCTOR"
        ? (status.get(String(employee.membershipId)) ?? "SUSPENDED")
        : "SUSPENDED";
    return {
      _id: row._id,
      id: String(row._id),
      staffId: String(row.staffId),
      name: employee?.displayName ?? "Unavailable doctor",
      departmentId: departmentName ? String(employee?.departmentId) : null,
      departmentName: departmentName ?? null,
      employeeStatus,
      specialization: row.specialization,
      qualifications: row.qualifications,
      hours: row.hours,
    };
  });
}
function publicDoctor({
  _id,
  ...data
}: Awaited<ReturnType<typeof describe>>[number]) {
  return { ...data, id: String(_id) };
}
export async function doctors({ tenant }: SchedulingAccess, query: Page) {
  const { limit, filter } = paginate(query);
  const rows = await DoctorProfile.find({
    hospitalId: tenant.hospitalId,
    ...filter,
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  return pageOf(await describe(tenant.hospitalId, rows), limit, publicDoctor);
}
export async function candidates({ tenant }: SchedulingAccess, query: Page) {
  const { limit, filter } = paginate(query);
  const rows = await StaffProfile.find({
    hospitalId: tenant.hospitalId,
    kind: "DOCTOR",
    ...filter,
  })
    .select("displayName")
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  return pageOf(rows, limit, (row) => ({
    id: String(row._id),
    name: row.displayName,
  }));
}
export async function doctor({ tenant }: SchedulingAccess, id: Types.ObjectId) {
  const row = await DoctorProfile.findOne({
    hospitalId: tenant.hospitalId,
    _id: id,
  }).lean();
  if (!row) throw missing();
  const current = (await describe(tenant.hospitalId, [row]))[0];
  if (!current) throw missing();
  return publicDoctor(current);
}
export async function createDoctor(
  access: SchedulingAccess,
  { staffId, ...input }: z.infer<typeof createDoctorInput>,
) {
  try {
    const id = await write(access, async (session) => {
      const hospitalId = access.tenant.hospitalId;
      if (
        !(await StaffProfile.exists({
          _id: oid(staffId),
          hospitalId,
          kind: "DOCTOR",
        }).session(session))
      )
        throw missing();
      const row = await new DoctorProfile({
        hospitalId,
        staffId: oid(staffId),
        ...input,
      }).save({ session });
      await audit(access, row._id, "DOCTOR_CREATED", session);
      return row._id;
    });
    return doctor(access, id);
  } catch (error) {
    if (duplicate(error))
      throw new HttpError(
        409,
        "DOCTOR_EXISTS",
        "This employee already has a doctor profile.",
      );
    throw error;
  }
}
export async function updateDoctor(
  access: SchedulingAccess,
  id: Types.ObjectId,
  update: z.infer<typeof doctorInput> | z.infer<typeof doctorScheduleInput>,
) {
  await write(access, async (session) => {
    const result = await DoctorProfile.updateOne(
      { _id: id, hospitalId: access.tenant.hospitalId },
      { $set: update, $inc: { revision: 1 } },
      { session },
    );
    if (!result.matchedCount) throw missing();
    await audit(
      access,
      id,
      "hours" in update ? "DOCTOR_SCHEDULE_UPDATED" : "DOCTOR_PROFILE_UPDATED",
      session,
    );
  });
  return doctor(access, id);
}

export async function activeDoctor(
  hospitalId: Types.ObjectId,
  doctorId: Types.ObjectId,
  departmentId: Types.ObjectId,
  session: ClientSession | null = null,
) {
  const filter = { _id: doctorId, hospitalId };
  // A booking writes the same profile document as a schedule update.
  const row = session
    ? await DoctorProfile.findOneAndUpdate(
        filter,
        { $inc: { revision: 1 } },
        { session, returnDocument: "after" },
      ).lean()
    : await DoctorProfile.findOne(filter).lean();
  if (!row) throw missing();
  const employee = await StaffProfile.findOne({
    _id: row.staffId,
    hospitalId,
    kind: "DOCTOR",
    departmentId,
  })
    .select("membershipId displayName")
    .session(session)
    .lean();
  const department = await Department.findOne({ _id: departmentId, hospitalId })
    .select("name")
    .session(session)
    .lean();
  if (!employee || !department) throw missing();
  if (
    !(await Membership.exists({
      _id: employee.membershipId,
      hospitalId,
      status: "ACTIVE",
    }).session(session))
  ) {
    throw new HttpError(
      409,
      "DOCTOR_UNAVAILABLE",
      "This doctor is unavailable.",
    );
  }
  const settings = await HospitalSettings.findOne({ hospitalId })
    .select("timeZone")
    .session(session)
    .lean();
  return {
    doctorName: employee.displayName,
    departmentName: department.name,
    timeZone: settings?.timeZone ?? "UTC",
    hours: row.hours,
  };
}

export async function availability(
  { tenant }: SchedulingAccess,
  doctorId: Types.ObjectId,
  departmentId: Types.ObjectId,
  date: string,
  duration: number,
  excluded?: Types.ObjectId,
) {
  const hospitalId = tenant.hospitalId;
  const target = await activeDoctor(hospitalId, doctorId, departmentId);
  const { start, end } = utcDay(date);
  const reserved = await SlotReservation.find({
    hospitalId,
    doctorId,
    ...(excluded ? { appointmentId: { $ne: excluded } } : {}),
    startsAt: { $gte: start, $lt: new Date(end.getTime() + duration * 60_000) },
  })
    .select("startsAt")
    .lean();
  const busy = new Set(reserved.map(({ startsAt }) => startsAt.getTime()));
  const works = scheduleCheck(target.timeZone, target.hours);
  const now = Date.now();
  const starts = slotsFor(start, 1440).filter(
    (at) =>
      at.getTime() > now &&
      slotsFor(at, duration).every(
        (slot) => works(slot) && !busy.has(slot.getTime()),
      ),
  );
  return {
    timeZone: target.timeZone,
    starts: starts.map((at) => at.toISOString()),
  };
}
