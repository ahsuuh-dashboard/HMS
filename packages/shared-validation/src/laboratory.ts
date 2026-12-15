import { z } from "zod";
import { objectIdSchema } from "./auth.js";

export const labGrants = {
  catalog: ["lab.catalog"],
  doctor: ["lab.order", "lab.doctor"],
  coordinator: ["lab.coordinate"],
  technician: ["lab.technician"],
  verifier: ["lab.verify"],
  patient: ["lab.patient"],
} as const;
export const labPermissions = Object.values(labGrants).flat();
const name = z.string().trim().min(1).max(120);
export const testInput = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/),
  name,
  specimen: name,
  unit: z.string().trim().max(40),
  referenceRange: z.string().trim().max(120),
});
export const testDefinition = testInput.extend({
  id: objectIdSchema,
  active: z.boolean(),
});
export const labOrderInput = z.strictObject({
  encounterId: objectIdSchema,
  testId: objectIdSchema,
  requestKey: objectIdSchema,
});
export const labStages = [
  "REQUESTED",
  "COLLECTED",
  "IN_TESTING",
  "RESULT_ENTERED",
  "VERIFIED",
  "FINALIZED",
] as const;
export const labStage = z.enum(labStages);
export const labVersion = z.strictObject({
  version: z.number().int().nonnegative(),
});
export const labAssign = labVersion.extend({ membershipId: objectIdSchema });
export const labCollect = labVersion.extend({
  accession: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/),
});
export const labResult = labVersion.extend({
  result: z.string().trim().min(1).max(500),
});
export const labQuery = z.strictObject({
  after: objectIdSchema.optional(),
  patientId: objectIdSchema.optional(),
  stage: labStage.optional(),
});
export const labRecord = z.object({
  id: objectIdSchema,
  encounterId: objectIdSchema,
  patientNumber: z.string(),
  patientName: z.string(),
  test: testInput,
  stage: labStage,
  version: z.number().int(),
  result: z.string().optional(),
  technicianId: objectIdSchema.optional(),
  accession: z.string().optional(),
  collectedAt: z.iso.datetime().optional(),
  requestedAt: z.iso.datetime(),
  finalizedAt: z.iso.datetime().optional(),
});
export const labQueue = z.object({
  items: z.array(labRecord),
  nextCursor: objectIdSchema.nullable(),
});
export const labCatalog = z.object({
  items: z.array(testDefinition),
  nextCursor: objectIdSchema.nullable(),
});
export const labTechnicians = z.object({
  items: z.array(z.object({ id: objectIdSchema, name: z.string() })),
  nextCursor: objectIdSchema.nullable(),
});
export const labEncounters = z.object({
  items: z.array(
    z.object({
      id: objectIdSchema,
      patientId: objectIdSchema,
      name: z.string(),
      number: z.string(),
      openedAt: z.iso.datetime(),
    }),
  ),
  nextCursor: objectIdSchema.nullable(),
});
export type LabRecord = z.infer<typeof labRecord>;
export type LabTestInput = z.infer<typeof testInput>;
export type LabStage = z.infer<typeof labStage>;
export type LabPermission = (typeof labPermissions)[number];
