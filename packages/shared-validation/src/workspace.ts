import { z } from "zod";
import { objectIdSchema as id } from "./auth.js";
export const nursingPermissions = ["vitals.view", "vitals.create"] as const;
const measurement = z.number().finite().nonnegative().max(1000);
const values = z.object({
  temperatureC: measurement.optional(),
  pulseBpm: measurement.optional(),
  respiratoryRate: measurement.optional(),
  oxygenPercent: measurement.max(100).optional(),
  systolicMmHg: measurement.optional(),
  diastolicMmHg: measurement.optional(),
});
export const vitalsInput = z
  .strictObject({ key: id, ...values.shape })
  .refine(
    (input) =>
      Object.entries(input).some(
        ([field, value]) => field !== "key" && value !== undefined,
      ),
    "Enter at least one measurement.",
  )
  .refine(
    (values) =>
      (values.systolicMmHg === undefined) ===
      (values.diastolicMmHg === undefined),
    "Enter both blood pressure readings.",
  );
export const vitalEntry = z.object({
  id,
  recordedAt: z.iso.datetime(),
  recorder: z.string(),
  values,
});
export const careVisit = z.object({
  id,
  patientName: z.string(),
  patientNumber: z.string(),
  startsAt: z.iso.datetime(),
});
export const careNurse = z.object({ id, name: z.string() });
const page = <T extends z.ZodType>(schema: T) =>
  z.object({ items: z.array(schema), nextCursor: id.nullable() });
export const vitalsPage = page(vitalEntry);
export const careQueue = page(careVisit);
export const nursePage = page(careNurse);
export const workspaceMetrics = z.object({
  metrics: z.array(
    z.object({ label: z.string(), count: z.number().int().nonnegative() }),
  ),
});
