import { z } from "zod";
import { objectIdSchema as id } from "./auth.js";
import { planIds, timeZones } from "./platform.js";
import { patientPermissions } from "./patients.js";
import { schedulingPermissions } from "./scheduling.js";

export const adminHospitalStatus = z.enum(["ACTIVE", "SUSPENDED"]);
export const adminHospitalSettings = z.strictObject({
  timeZone: z.enum(timeZones),
  locale: z.enum(["en-PK", "en-US", "en-GB", "en-AE"]),
  currency: z.enum(["PKR", "USD", "GBP", "AED"]),
});
const hospital = z.object({
  _id: id,
  name: z.string(),
  code: z.string(),
  status: adminHospitalStatus,
  city: z.string().optional(),
});
const profile = z.object({
  contactName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
});
export const adminHospital = hospital.extend({
  ...profile.shape,
  settings: adminHospitalSettings,
  subscription: z
    .object({
      planCode: z.enum(planIds),
      status: z.string(),
      startsAt: z.iso.datetime(),
      endsAt: z.iso.datetime().nullish(),
    })
    .nullable(),
  invitation: z
    .object({
      expiresAt: z.iso.datetime(),
      acceptedAt: z.iso.datetime().nullish(),
    })
    .nullable(),
});
export const adminDepartment = z.object({ _id: id, name: z.string() });
export const adminRole = adminDepartment.extend({
  permissions: z.array(z.string()),
});
export const adminStaff = z.object({
  _id: id,
  membershipId: id,
  displayName: z.string(),
  email: z.string(),
  jobTitle: z.string(),
  kind: z.enum(["DOCTOR", "STAFF"]),
  departmentId: id.nullish(),
  membership: z
    .object({ roleId: id, status: z.enum(["ACTIVE", "SUSPENDED", "INVITED"]) })
    .nullable(),
});
export const staffInviteResponse = z.object({
  id,
  status: z.literal("INVITED"),
});
export const membershipPreferences = z.object({
  preferredName: z.string().nullable(),
});
export const workforceOwnerRole = "Hospital Administrator";
export const workforceDelegablePermissions = [
  "workspace.view",
  "workspace.preferences.view",
  "workspace.preferences.manage",
  "staff.manage",
  "departments.manage",
  "settings.manage",
  ...patientPermissions,
  ...schedulingPermissions,
] as const;
const list = <T extends z.ZodType>(schema: T) =>
  z.object({ items: z.array(schema), nextCursor: id.nullable() });
export const adminHospitals = list(hospital);
export const adminDepartments = list(adminDepartment);
export const adminRoles = list(adminRole);
export const adminStaffPage = list(adminStaff);
export type AdminHospital = z.infer<typeof adminHospital>;
export type AdminRole = z.infer<typeof adminRole>;
export type AdminStaff = z.infer<typeof adminStaff>;
