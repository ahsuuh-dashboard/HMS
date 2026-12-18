import type {
  ApiErrorResponse,
  HealthResponse,
  ReadinessResponse,
} from "@medaxis/types";
import { z } from "zod";

export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
}) satisfies z.ZodType<ApiErrorResponse>;

export const healthSchema = z.object({
  status: z.literal("ok"),
}) satisfies z.ZodType<HealthResponse>;

export const readinessSchema = z.object({
  status: z.enum(["ready", "unavailable"]),
}) satisfies z.ZodType<ReadinessResponse>;

export * from "./platform.js";
export * from "./hospital.js";
export * from "./auth.js";
export * from "./patients.js";
export * from "./scheduling.js";
export * from "./clinical.js";
export * from "./laboratory.js";
export * from "./pharmacy.js";
export * from "./billing.js";
export * from "./administration.js";
export * from "./workspace.js";
export * from "./reporting.js";
export * from "./public-booking.js";
