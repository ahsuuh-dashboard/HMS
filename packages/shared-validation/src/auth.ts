import { z } from "zod";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const token = z.string().regex(/^[\w-]{43}$/);
export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
export const resetRequestSchema = z.strictObject({ email });
export const resetCompleteSchema = z.strictObject({
  token,
  password: z.string().min(12).max(128),
});
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i);
export const selectMembershipSchema = z.strictObject({
  membershipId: objectIdSchema,
});
export const membershipPreferencesSchema = z.strictObject({
  preferredName: z.string().trim().min(1).max(120),
});

export const authenticatedSessionSchema = z.object({
  account: z.object({
    id: objectIdSchema,
    name: z.string(),
    email: z.string(),
    accountType: z.enum(["PLATFORM_ADMIN", "HOSPITAL_USER"]),
  }),
  memberships: z.array(
    z.object({ membershipId: objectIdSchema, hospitalName: z.string() }),
  ),
  tenant: z
    .object({
      hospitalId: objectIdSchema,
      membershipId: objectIdSchema,
      hospitalName: z.string(),
    })
    .nullable(),
  permissions: z.array(z.string()),
  csrfToken: token,
  expiresAt: z.iso.datetime(),
  passkey: z.object({ verifiedAt: z.iso.datetime().nullable() }).optional(),
});

export type AuthenticatedSessionResponse = z.infer<
  typeof authenticatedSessionSchema
>;
