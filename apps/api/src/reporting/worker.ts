import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import type { NotificationKind } from "@medaxis/validation";
import {
  getPlatformPermissions,
  resolveTenant,
} from "../auth/authorization.js";
import {
  Hospital,
  HospitalAudit,
  Membership,
  PlatformAudit,
  PlatformGrant,
  Subscription,
  User,
} from "../auth/models.js";
import { HospitalSettings } from "../hospitals/models.js";
import { LabAccess, LabOrder } from "../laboratory/models.js";
import { Medicine } from "../pharmacy/models.js";
import { AppointmentRecord, DoctorProfile } from "../scheduling/models.js";
import { StaffProfile } from "../workforce/models.js";
import { Notification, NotificationJob } from "./models.js";
import { businessDate, stockTotals } from "./reports.js";

const minute = 60_000;
const day = 24 * 60 * minute;
const delay = (failures: number) =>
  Math.min(60, 2 ** Math.min(failures, 6)) * minute;
type HospitalTarget = { _id: Types.ObjectId; name: string; status: string };
type Recipient = {
  userId: Types.ObjectId;
  membershipId?: Types.ObjectId;
  permission: string;
};
type Alert = { key: string; kind: NotificationKind; message: string };

async function publish(
  hospital: HospitalTarget,
  recipient: Recipient,
  alert: Alert,
  now: Date,
) {
  const user = await User.findOne({ _id: recipient.userId, status: "ACTIVE" })
    .select("name email accountType credentialVersion")
    .lean();
  if (!user) return;
  const tenant = recipient.membershipId
    ? await resolveTenant(user, recipient.membershipId)
    : null;
  const valid = recipient.membershipId
    ? tenant?.hospitalId.equals(hospital._id) &&
      tenant.permissions.includes(recipient.permission)
    : (await getPlatformPermissions(user)).includes(recipient.permission);
  if (!valid) return;
  const scope: "TENANT" | "PLATFORM" = recipient.membershipId
    ? "TENANT"
    : "PLATFORM";
  const filter = {
    hospitalId: hospital._id,
    recipientId: user._id,
    scope,
    key:
      (recipient.membershipId ? String(recipient.membershipId) + ":" : "") +
      alert.key,
  } as const;
  try {
    await Notification.updateOne(
      filter,
      {
        $setOnInsert: {
          ...filter,
          membershipId: recipient.membershipId,
          permission: recipient.permission,
          kind: alert.kind,
          hospitalName: hospital.name,
          message: alert.message,
          createdAt: now,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== 11000
    )
      throw error;
  }
}

async function tenantRecipients(hospitalId: Types.ObjectId) {
  const people: (Recipient & { grants: readonly string[] })[] = [];
  for await (const membership of Membership.find({
    hospitalId,
    status: "ACTIVE",
  })
    .select("userId")
    .lean()
    .cursor()) {
    const user = await User.findOne({
      _id: membership.userId,
      status: "ACTIVE",
      accountType: "HOSPITAL_USER",
    })
      .select("name email accountType credentialVersion")
      .lean();
    const context = user && (await resolveTenant(user, membership._id));
    if (context?.hospitalId.equals(hospitalId))
      people.push({
        userId: context.userId,
        membershipId: context.membershipId,
        permission: "",
        grants: context.permissions,
      });
  }
  return people;
}
async function platformRecipients() {
  const grants = await PlatformGrant.find({
    permission: "platform.reports.view",
  })
    .select("userId")
    .lean();
  return grants.map(({ userId }) => ({
    userId,
    permission: "platform.reports.view",
  }));
}
async function doctorMembership(
  hospitalId: Types.ObjectId,
  id: Types.ObjectId,
) {
  const doctor = await DoctorProfile.findOne({ hospitalId, _id: id })
    .select("staffId")
    .lean();
  const staff =
    doctor &&
    (await StaffProfile.findOne({
      hospitalId,
      _id: doctor.staffId,
      kind: "DOCTOR",
    })
      .select("membershipId")
      .lean());
  return staff?.membershipId;
}
export async function scanHospital(
  hospital: HospitalTarget,
  since: Date,
  now: Date,
) {
  const hospitalId = hospital._id;
  const subscription = await Subscription.findOne({
    hospitalId,
    status: "ACTIVE",
    endsAt: { $gt: now, $lte: new Date(now.getTime() + 7 * day) },
  })
    .select("endsAt")
    .lean();
  const platform = await platformRecipients();
  const expiry: Alert | null = subscription?.endsAt
    ? {
        key: "expiry:" + subscription.endsAt.toISOString(),
        kind: "SUBSCRIPTION_EXPIRY",
        message: "The hospital subscription expires within seven days.",
      }
    : null;
  if (expiry)
    for (const recipient of platform)
      await publish(hospital, recipient, expiry, now);
  for await (const event of PlatformAudit.find({
    targetId: hospitalId,
    outcome: "SUCCESS",
    event: "HOSPITAL_SUSPENDED",
    occurredAt: { $gte: since, $lte: now },
  })
    .select("_id")
    .lean()
    .cursor()) {
    const alert = {
      key: "suspension:" + event._id,
      kind: "HOSPITAL_SUSPENDED",
      message: "A hospital was suspended.",
    } as const;
    for (const recipient of platform)
      await publish(hospital, recipient, alert, now);
  }
  if (hospital.status !== "ACTIVE") return;
  const people = await tenantRecipients(hospitalId);
  const byMember = new Map(
    people.map((person) => [String(person.membershipId), person]),
  );
  const deliver = async (
    alert: Alert,
    permission: string,
    member?: Types.ObjectId,
  ) => {
    const candidates = member ? [byMember.get(String(member))] : people;
    for (const person of candidates) {
      if (person?.grants.includes(permission))
        await publish(hospital, { ...person, permission }, alert, now);
    }
  };
  if (expiry) await deliver(expiry, "settings.manage");
  for await (const appointment of AppointmentRecord.find({
    hospitalId,
    status: { $in: ["SCHEDULED", "CONFIRMED"] },
    startsAt: { $gt: now, $lte: new Date(now.getTime() + day) },
  })
    .select("doctorId startsAt")
    .lean()
    .cursor()) {
    const doctor = await doctorMembership(hospitalId, appointment.doctorId);
    const alert = {
      key:
        "appointment:" +
        appointment._id +
        ":" +
        appointment.startsAt.toISOString(),
      kind: "APPOINTMENT_REMINDER",
      message: "There is an upcoming appointment. Review the schedule.",
    } as const;
    if (doctor) await deliver(alert, "medical_records.view", doctor);
    await deliver(alert, "appointments.manage");
  }
  for await (const order of LabOrder.find({
    hospitalId,
    stage: "FINALIZED",
    finalizedAt: { $gte: since, $lte: now },
  })
    .select("requesterId patientId")
    .lean()
    .cursor()) {
    const alert = {
      key: "lab:" + order._id,
      kind: "LAB_FINALIZED",
      message: "A laboratory report is ready. Open the laboratory workspace.",
    } as const;
    await deliver(alert, "lab.doctor", order.requesterId);
    const linked = await LabAccess.findOne({
      hospitalId,
      patientId: order.patientId,
      permissions: "lab.patient",
    })
      .select("membershipId userId")
      .lean();
    if (
      linked &&
      byMember.get(String(linked.membershipId))?.userId.equals(linked.userId)
    )
      await deliver(alert, "lab.patient", linked.membershipId);
  }
  const settings = await HospitalSettings.findOne({ hospitalId })
    .select("timeZone")
    .lean();
  const today = businessDate(now, settings?.timeZone ?? "UTC");
  const low = await Medicine.aggregate<{ _id: Types.ObjectId }>([
    { $match: { hospitalId, active: true } },
    ...stockTotals(hospitalId, today),
    { $match: { $expr: { $lte: ["$available", "$lowStock"] } } },
    { $limit: 1 },
    { $project: { _id: 1 } },
  ]);
  if (low.length)
    await deliver(
      {
        key: "stock:" + today,
        kind: "LOW_STOCK",
        message: "Some medicines are at or below their stock threshold.",
      },
      "inventory.view",
    );
  for await (const event of HospitalAudit.find({
    hospitalId,
    outcome: "SUCCESS",
    event: {
      $in: [
        "STAFF_INVITED",
        "STAFF_UPDATED",
        "ROLE_PERMISSIONS_UPDATED",
        "HOSPITAL_SETTINGS_UPDATED",
        "BILLING_ACCESS_UPDATED",
        "NURSING_ACCESS_UPDATED",
        "REPORTING_ACCESS_UPDATED",
      ],
    },
    occurredAt: { $gte: since, $lte: now },
  })
    .select("_id")
    .lean()
    .cursor()) {
    await deliver(
      {
        key: "admin:" + event._id,
        kind: "ADMINISTRATIVE",
        message: "A hospital administration change was recorded.",
      },
      "staff.manage",
    );
  }
}

export async function runHospitalJob(
  hospitalId: Types.ObjectId,
  now = new Date(),
  scan = scanHospital,
) {
  const hospital = await Hospital.findById(hospitalId)
    .select("name status")
    .lean();
  if (!hospital) return "skipped";
  try {
    await NotificationJob.updateOne(
      { hospitalId },
      {
        $setOnInsert: {
          hospitalId,
          dueAt: now,
          completedThrough: new Date(now.getTime() - day),
          failures: 0,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== 11000
    )
      throw error;
  }
  const claim = randomUUID();
  const job = await NotificationJob.findOneAndUpdate(
    {
      hospitalId,
      dueAt: { $lte: now },
      $or: [
        { claimedUntil: { $exists: false } },
        { claimedUntil: { $lte: now } },
      ],
    },
    { $set: { claim, claimedUntil: new Date(now.getTime() + 5 * minute) } },
    { returnDocument: "after" },
  ).lean();
  if (!job) return "skipped";
  const filter = { hospitalId, _id: job._id, claim };
  try {
    await scan(hospital, job.completedThrough, now);
    await NotificationJob.updateOne(filter, {
      $set: {
        completedThrough: now,
        dueAt: new Date(now.getTime() + minute),
        failures: 0,
      },
      $unset: { claim: "", claimedUntil: "" },
    });
    return "completed";
  } catch {
    const result = await NotificationJob.updateOne(filter, {
      $set: { dueAt: new Date(now.getTime() + delay(job.failures + 1)) },
      $inc: { failures: 1 },
      $unset: { claim: "", claimedUntil: "" },
    });
    if (result.matchedCount)
      console.warn("Notification scan scheduled for retry", {
        jobId: String(job._id),
        failures: job.failures + 1,
      });
    return "retry";
  }
}
export function startNotifications(connected: () => boolean) {
  let cursor: Types.ObjectId | undefined;
  let working: Promise<void> | undefined;
  async function tick() {
    const rows = await Hospital.find(cursor ? { _id: { $gt: cursor } } : {})
      .select("_id")
      .sort({ _id: 1 })
      .limit(25)
      .lean();
    for (const row of rows) await runHospitalJob(row._id);
    cursor = rows.length === 25 ? rows.at(-1)?._id : undefined;
  }
  function schedule() {
    if (!connected() || working) return;
    working = tick()
      .catch(() => console.error("Notification worker tick failed"))
      .finally(() => {
        working = undefined;
      });
  }
  const timer = setInterval(schedule, minute);
  timer.unref();
  schedule();
  return async () => {
    clearInterval(timer);
    await working;
  };
}
