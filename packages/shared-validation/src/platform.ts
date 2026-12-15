import { z } from "zod";

export const planIds = ["essential", "professional", "enterprise"] as const;
export const timeZones = [
  "UTC",
  "Asia/Karachi",
  "Asia/Dubai",
  "Europe/London",
  "America/New_York",
] as const;

const requiredText = (label: string, limit = 120) =>
  z
    .string()
    .trim()
    .min(1, label + " is required.")
    .max(limit);

export const hospitalDraftSchema = z.object({
  name: requiredText("Hospital name"),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[A-Z0-9][A-Z0-9-]{1,19}$/,
      "Use 2–20 letters, numbers, or hyphens.",
    ),
  contactName: requiredText("Contact person"),
  email: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid hospital email address.")),
  phone: z
    .string()
    .trim()
    .min(1, "Phone is required.")
    .max(30)
    .regex(/^\+?[\d\s().-]+$/, "Enter a valid phone number.")
    .refine(
      (value) => value.replace(/\D/g, "").length >= 7,
      "Enter at least 7 digits.",
    ),
  address: requiredText("Street address", 200),
  city: requiredText("City"),
  planId: z.enum(planIds),
  adminName: requiredText("Administrator name"),
  adminEmail: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid administrator email address.")),
});

export const platformSettingsSchema = z.object({
  name: requiredText("Platform name"),
  supportEmail: z
    .string()
    .trim()
    .pipe(z.email("Enter a valid support email address.")),
  timeZone: z.enum(timeZones),
});

export type HospitalDraft = z.infer<typeof hospitalDraftSchema>;
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;
