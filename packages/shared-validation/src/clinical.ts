import { z } from "zod";
import { objectIdSchema } from "./auth.js";
import { stockQuantity } from "./pharmacy.js";

export const clinicalPermissions = [
  "medical_records.view",
  "medical_records.create",
  "medical_records.sign",
  "medical_records.amend",
  "medical_records.attachments.manage",
] as const;
const text = (max: number) => z.string().trim().min(1).max(max);
export const encounterInput = z.strictObject({ appointmentId: objectIdSchema });
const diagnosis = z.strictObject({
  name: text(200),
  code: z.string().trim().max(32).optional(),
});
export const noteInput = z.strictObject({
  narrative: text(12000),
  diagnoses: z.array(diagnosis).max(20),
});
export const prescriptionInput = z.strictObject({
  medications: z
    .array(
      z.strictObject({
        medication: text(320),
        dose: text(100),
        route: text(100),
        frequency: text(120),
        duration: text(120),
        instructions: z.string().trim().max(600),
        pharmacy: z
          .strictObject({ medicineId: objectIdSchema, quantity: stockQuantity })
          .optional(),
      }),
    )
    .min(1)
    .max(20)
    .refine((items) => {
      const linked = items.flatMap((item) =>
        item.pharmacy ? [item.pharmacy.medicineId.toLowerCase()] : [],
      );
      return new Set(linked).size === linked.length;
    }, "Use each pharmacy product at most once."),
  instructions: z.string().trim().max(1500),
});
const entry = z.object({
  id: objectIdSchema,
  predecessorId: objectIdSchema.nullable(),
  authorName: z.string(),
  authoredAt: z.iso.datetime(),
  signedAt: z.iso.datetime().nullable(),
  signerName: z.string().nullable(),
  amendmentReason: z.string().nullable(),
});
export const clinicalNoteSchema = entry.extend({ content: noteInput });
export const clinicalPrescriptionSchema = entry.extend({
  content: prescriptionInput,
});
export const clinicalAttachmentType = z.enum([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
]);
export const clinicalAttachmentSchema = z.object({
  id: objectIdSchema,
  name: z.string(),
  mediaType: clinicalAttachmentType,
  size: z.number().int(),
  uploadedAt: z.iso.datetime(),
});
export const clinicalVisitSchema = z.object({
  id: objectIdSchema,
  appointmentId: objectIdSchema,
  patientId: objectIdSchema,
  patientNumber: z.string(),
  patientName: z.string(),
  doctorName: z.string(),
  startsAt: z.iso.datetime(),
  openedAt: z.iso.datetime(),
});
export const clinicalVisitPageSchema = z.object({
  items: z.array(clinicalVisitSchema),
  nextCursor: objectIdSchema.nullable(),
});
export const clinicalVisitDetailSchema = clinicalVisitSchema.extend({
  notes: z.array(clinicalNoteSchema),
  prescriptions: z.array(clinicalPrescriptionSchema),
  attachments: z.array(clinicalAttachmentSchema),
  entriesNextCursor: objectIdSchema.nullable(),
  attachmentsNextCursor: objectIdSchema.nullable(),
});
export const clinicalQueueSchema = z.object({
  items: z.array(
    z.object({
      appointmentId: objectIdSchema,
      patientNumber: z.string(),
      startsAt: z.iso.datetime(),
    }),
  ),
  nextCursor: objectIdSchema.nullable(),
});
export const prescriptionPrintSchema = z.object({
  visit: clinicalVisitSchema,
  prescription: clinicalPrescriptionSchema,
});
export type ClinicalNoteInput = z.infer<typeof noteInput>;
export type ClinicalPrescriptionInput = z.infer<typeof prescriptionInput>;
export type ClinicalAttachmentType = z.infer<typeof clinicalAttachmentType>;
