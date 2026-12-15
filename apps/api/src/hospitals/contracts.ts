import { z } from "zod";
import {
  hospitalDraftSchema,
  patientPermissions,
  schedulingPermissions,
  planIds,
  adminHospitalSettings,
} from "@medaxis/validation";
export const createHospitalSchema = hospitalDraftSchema.strict();
export const patchProfileSchema = hospitalDraftSchema
  .omit({ planId: true, adminEmail: true, adminName: true })
  .partial()
  .strict()
  .refine((fields) => Object.keys(fields).length > 0);
export const statusSchema = z.strictObject({
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});
export const subscriptionSchema = z.strictObject({ planId: z.enum(planIds) });
export const settingsSchema = adminHospitalSettings;
export const listSchema = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .transform(Number)
    .optional(),
  after: z
    .string()
    .regex(/^[0-9a-f]{24}$/i)
    .optional(),
  status: statusSchema.shape.status.optional(),
});
export const acceptSchema = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  password: z.string().min(12).max(128),
});
export const idempotencySchema = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
export const hospitalPlatformPermissions = [
  "platform.hospitals.view",
  "platform.hospitals.manage",
  "platform.subscriptions.manage",
] as const;
export const initialAdminPermissions = [
  "workspace.view",
  "workspace.preferences.view",
  "workspace.preferences.manage",
  "staff.manage",
  "departments.manage",
  "roles.manage",
  "settings.manage",
  ...patientPermissions,
  ...schedulingPermissions,
] as const;
