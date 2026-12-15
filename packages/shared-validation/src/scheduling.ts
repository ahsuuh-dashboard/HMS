import { z } from "zod";
import { objectIdSchema } from "./auth.js";

export const schedulingPermissions = [
  "doctors.view",
  "doctors.manage",
  "appointments.view",
  "appointments.create",
  "appointments.manage",
] as const;
export const appointmentStatus = z.enum([
  "SCHEDULED",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
]);
export type AppointmentStatus = z.infer<typeof appointmentStatus>;
const text = z.string().trim().min(1).max(120);
const minute = z.number().int().min(0).max(1440).multipleOf(15);
const hours = z
  .strictObject({
    weekday: z.number().int().min(0).max(6),
    startMinute: minute,
    endMinute: minute,
  })
  .refine(
    (rule) => rule.endMinute > rule.startMinute,
    "Choose a time after the start.",
  );
export const doctorInput = z.strictObject({
  specialization: text,
  qualifications: z.array(text).min(1).max(12),
});
export const createDoctorInput = doctorInput.extend({
  staffId: objectIdSchema,
});
export const doctorScheduleInput = z
  .strictObject({ hours: z.array(hours).max(28) })
  .superRefine(({ hours }, ctx) => {
    const ordered = [...hours].sort(
      (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute,
    );
    if (
      ordered.some(
        (rule, i) =>
          i > 0 &&
          ordered[i - 1]?.weekday === rule.weekday &&
          (ordered[i - 1]?.endMinute ?? 0) > rule.startMinute,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["hours"],
        message: "Working intervals on the same day cannot overlap.",
      });
    }
  });
const duration = z.number().int().min(15).max(120).multipleOf(15);
const time = z.strictObject({
  startsAt: z.iso.datetime(),
  durationMinutes: duration,
});
const version = z.number().int().nonnegative();
export const bookInput = time.extend({
  doctorId: objectIdSchema,
  departmentId: objectIdSchema,
  patientId: objectIdSchema,
});
export const rescheduleInput = bookInput
  .omit({ patientId: true })
  .extend({ version });
export const transitionInput = z.strictObject({
  status: appointmentStatus,
  version,
});
const doctor = doctorInput.extend({
  id: objectIdSchema,
  staffId: objectIdSchema,
  name: z.string(),
  departmentId: objectIdSchema.nullable(),
  departmentName: z.string().nullable(),
  employeeStatus: z.enum(["ACTIVE", "SUSPENDED", "INVITED"]),
  hours: doctorScheduleInput.shape.hours,
});
export const doctorSchema = doctor;
export const doctorPageSchema = z.object({
  items: z.array(doctor),
  nextCursor: objectIdSchema.nullable(),
});
export const doctorCandidatePageSchema = z.object({
  items: z.array(z.object({ id: objectIdSchema, name: z.string() })),
  nextCursor: objectIdSchema.nullable(),
});
export const availabilitySchema = z.object({
  timeZone: z.string(),
  starts: z.array(z.iso.datetime()),
});
export const appointmentSchema = bookInput.extend({
  id: objectIdSchema,
  doctorName: z.string(),
  patientNumber: z.string(),
  departmentName: z.string(),
  status: appointmentStatus,
  version,
});
export const appointmentPageSchema = z.object({
  items: z.array(appointmentSchema),
  nextCursor: objectIdSchema.nullable(),
});
export const appointmentHistorySchema = z.object({
  items: z.array(
    z.object({
      id: objectIdSchema,
      event: z.enum(["BOOKED", "RESCHEDULED", "STATUS_CHANGED"]),
      status: appointmentStatus,
      startsAt: z.iso.datetime(),
      occurredAt: z.iso.datetime(),
    }),
  ),
  nextCursor: objectIdSchema.nullable(),
});
export type Doctor = z.infer<typeof doctorSchema>;
export type Appointment = z.infer<typeof appointmentSchema>;
export type Booking = z.infer<typeof bookInput>;
