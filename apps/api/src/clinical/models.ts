import { Schema, model, type Types } from "mongoose";
import type {
  ClinicalAttachmentType,
  ClinicalNoteInput,
  ClinicalPrescriptionInput,
} from "@medaxis/validation";

const immutableId = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const immutableText = {
  type: String,
  required: true,
  immutable: true,
} as const;
const immutableDate = { type: Date, required: true, immutable: true } as const;
export const Encounter = model(
  "Encounter",
  new Schema({
    hospitalId: immutableId,
    appointmentId: immutableId,
    patientId: immutableId,
    doctorId: immutableId,
    patientName: immutableText,
    patientNumber: immutableText,
    doctorName: immutableText,
    startsAt: immutableDate,
    openedAt: immutableDate,
    revision: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, appointmentId: 1 }, { unique: true })
    .index({ hospitalId: 1, doctorId: 1, _id: -1 })
    .index({ hospitalId: 1, patientId: 1, _id: -1 }),
);

export type EntryRecord = {
  hospitalId: Types.ObjectId;
  encounterId: Types.ObjectId;
  kind: "NOTE" | "PRESCRIPTION";
  authorId: Types.ObjectId;
  authorName: string;
  authoredAt: Date;
  content: ClinicalNoteInput | ClinicalPrescriptionInput;
  predecessorId?: Types.ObjectId;
  amendmentReason?: string;
  signedAt?: Date;
  signerId?: Types.ObjectId;
  signerName?: string;
};
export const ClinicalEntry = model(
  "ClinicalEntry",
  new Schema<EntryRecord>({
    hospitalId: immutableId,
    encounterId: immutableId,
    kind: {
      type: String,
      enum: ["NOTE", "PRESCRIPTION"],
      required: true,
      immutable: true,
    },
    authorId: immutableId,
    authorName: immutableText,
    authoredAt: immutableDate,
    content: { type: Schema.Types.Mixed, required: true, immutable: true },
    predecessorId: { type: Schema.Types.ObjectId, immutable: true },
    amendmentReason: { type: String, immutable: true },
    signedAt: Date,
    signerId: Schema.Types.ObjectId,
    signerName: String,
  })
    .index({ hospitalId: 1, encounterId: 1, _id: 1 })
    .index(
      { hospitalId: 1, predecessorId: 1 },
      {
        unique: true,
        partialFilterExpression: { predecessorId: { $type: "objectId" } },
      },
    ),
);

export type AttachmentRecord = {
  hospitalId: Types.ObjectId;
  encounterId: Types.ObjectId;
  ownerId: Types.ObjectId;
  name: string;
  mediaType: ClinicalAttachmentType;
  size: number;
  uploadedAt: Date;
  payload: Buffer;
  keyId?: string;
  iv: Buffer;
  tag: Buffer;
};
export const ClinicalAttachment = model(
  "ClinicalAttachment",
  new Schema<AttachmentRecord>({
    hospitalId: immutableId,
    encounterId: immutableId,
    ownerId: immutableId,
    name: immutableText,
    mediaType: immutableText,
    size: { type: Number, required: true, immutable: true },
    uploadedAt: immutableDate,
    payload: { type: Buffer, required: true, select: false, immutable: true },
    keyId: { type: String, immutable: true },
    iv: { type: Buffer, required: true, select: false, immutable: true },
    tag: { type: Buffer, required: true, select: false, immutable: true },
  }).index({ hospitalId: 1, encounterId: 1, _id: 1 }),
);
export async function initializeClinicalModels() {
  await Promise.all([
    Encounter.init(),
    ClinicalEntry.init(),
    ClinicalAttachment.init(),
  ]);
}
