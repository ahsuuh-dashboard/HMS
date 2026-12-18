import {
  publicBookingInput,
  publicBookingReceipt,
  publicBookingSite,
  type publicService,
} from "@medaxis/validation";
import type { z } from "zod";
import { apiRequest } from "@/lib/api";

export type Service = z.infer<typeof publicService>;

export const serviceName: Record<Service, string> = {
  "primary-care": "Primary care",
  "specialist-consultation": "Specialist consultation",
  diagnostics: "Diagnostic services",
  rehabilitation: "Rehabilitation",
};

export const loadBookingSite = (signal: AbortSignal) =>
  apiRequest("/public/booking", publicBookingSite, { signal });

export const submitBookingRequest = (
  data: z.output<typeof publicBookingInput>,
  key: string,
) =>
  apiRequest("/public/booking", publicBookingReceipt, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      "X-MedAxis-Request": "1",
    },
    body: JSON.stringify(data),
  });
