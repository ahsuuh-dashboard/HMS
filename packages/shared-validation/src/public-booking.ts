import { z } from "zod";
import { objectIdSchema } from "./auth.js";

export const publicService = z.enum([
  "primary-care",
  "specialist-consultation",
  "diagnostics",
  "rehabilitation",
]);

export const publicBookingSite = z.object({
  hospitalName: z.string(),
  services: z.array(publicService).min(1),
});

export const publicBookingInput = z.strictObject({
  service: publicService,
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().max(254).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d(). -]{7,30}$/)
    .transform((value) => value.replace(/[(). -]/g, ""))
    .pipe(z.string().regex(/^\+?\d{7,15}$/)),
});

export const publicBookingReceipt = z.object({ reference: objectIdSchema });

export const publicBookingPage = z.object({
  items: z.array(
    publicBookingInput.extend({
      reference: objectIdSchema,
      receivedAt: z.iso.datetime(),
    }),
  ),
  nextCursor: objectIdSchema.nullable(),
});
