import { z } from "zod";
import {
  objectIdSchema,
  workforceDelegablePermissions,
  workforceOwnerRole,
} from "@medaxis/validation";
const name = z.string().trim().min(1).max(120);
const kind = z.enum(["DOCTOR", "STAFF"]);
const status = z.enum(["ACTIVE", "SUSPENDED"]);
export const departmentInput = z.strictObject({ name });
export const roleInput = z.strictObject({
  name,
  permissions: z.array(z.string().min(1).max(100)).max(50),
});
export const rolePermissions = roleInput.pick({ permissions: true });
export const staffInviteInput = z.strictObject({
  displayName: name,
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  jobTitle: name,
  kind,
  departmentId: objectIdSchema.nullable().optional(),
  roleId: objectIdSchema,
});
export const staffPatchInput = staffInviteInput
  .omit({ email: true })
  .extend({ status })
  .partial()
  .refine((data) => Object.keys(data).length > 0);
export const staffAcceptInput = z.strictObject({
  token: z.string().regex(/^[\w-]{43}$/),
  password: z.string().min(1).max(128),
});
export const rosterQuery = z.strictObject({
  after: objectIdSchema.optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .transform(Number)
    .optional(),
});
export const ownerRoleName = workforceOwnerRole;
export const delegablePermissions = workforceDelegablePermissions;
