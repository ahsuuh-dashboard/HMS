import { z } from "zod";
import { objectIdSchema } from "./auth.js";

export const patientPermissions = [
  "patients.view",
  "patients.profile.view",
  "patients.create",
  "patients.update",
  "patients.status.manage",
  "patients.history.view",
] as const;
export const patientStatus = z.enum(["ACTIVE", "INACTIVE"]);
export const patientSex = z.enum(["FEMALE", "MALE", "INTERSEX", "UNKNOWN"]);
const nullableText = (limit: number) =>
  z.string().trim().min(1).max(limit).nullable();
const birthDate = z.iso
  .date()
  .refine(
    (date) =>
      date >= "1900-01-01" && date <= new Date().toISOString().slice(0, 10),
    "Enter a birth date from 1900 through today.",
  )
  .nullable();
const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[\d\s().-]+$/)
  .refine(
    (value) => value.replace(/\D/g, "").length >= 7,
    "Enter at least seven digits.",
  )
  .nullable();
export const patientInput = z.strictObject({
  fullName: z
    .string()
    .trim()
    .min(1, "Enter the patient's full name.")
    .max(120)
    .transform((name) => name.replace(/\s+/g, " ")),
  birthDate,
  sex: patientSex.nullable(),
  phone,
  address: nullableText(240),
  emergencyName: nullableText(120),
  emergencyPhone: phone,
});
const version = z.number().int().nonnegative();
export const patientUpdate = patientInput.extend({ version });
export const patientStatusUpdate = z.strictObject({
  status: patientStatus,
  version,
});
export const patientSummarySchema = z.object({
  id: objectIdSchema,
  patientNumber: z.string(),
  fullName: z.string(),
  status: patientStatus,
});
export const patientPageSchema = z.object({
  items: z.array(patientSummarySchema),
  nextCursor: objectIdSchema.nullable(),
});
export const patientProfileSchema = patientInput
  .extend(patientSummarySchema.shape)
  .extend({
    version,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  });
export const patientHistorySchema = z.object({
  items: z.array(
    z.object({
      id: objectIdSchema,
      event: z.enum(["REGISTERED", "PROFILE_UPDATED", "STATUS_CHANGED"]),
      fields: z.array(z.string()),
      status: patientStatus.optional(),
      occurredAt: z.iso.datetime(),
    }),
  ),
  nextCursor: objectIdSchema.nullable(),
});
export type PatientInput = z.infer<typeof patientInput>;
export type PatientProfile = z.infer<typeof patientProfileSchema>;
