import { Schema, model } from "mongoose";
const hospitalId = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
export const Patient = model(
  "Patient",
  new Schema(
    {
      hospitalId,
      patientNumber: { type: String, required: true, immutable: true },
      registrationKey: {
        type: String,
        required: true,
        select: false,
        immutable: true,
      },
      registrationDigest: {
        type: String,
        required: true,
        select: false,
        immutable: true,
      },
      fullName: { type: String, required: true },
      searchName: { type: String, required: true, select: false },
      status: {
        type: String,
        enum: ["ACTIVE", "INACTIVE"],
        required: true,
        default: "ACTIVE",
      },
      birthDate: { type: String, default: null },
      sex: {
        type: String,
        enum: ["FEMALE", "MALE", "INTERSEX", "UNKNOWN", null],
        default: null,
      },
      phone: { type: String, default: null },
      address: { type: String, default: null },
      emergencyName: { type: String, default: null },
      emergencyPhone: { type: String, default: null },
      version: { type: Number, required: true, default: 0 },
    },
    { timestamps: true },
  )
    .index({ hospitalId: 1, patientNumber: 1 }, { unique: true })
    .index({ hospitalId: 1, registrationKey: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 })
    .index({ hospitalId: 1, status: 1, _id: -1 })
    .index({ hospitalId: 1, searchName: 1 }),
);
export const PatientEvent = model(
  "PatientEvent",
  new Schema({
    hospitalId,
    patientId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    event: {
      type: String,
      enum: ["REGISTERED", "PROFILE_UPDATED", "STATUS_CHANGED"],
      required: true,
    },
    fields: { type: [String], default: [] },
    status: { type: String, enum: ["ACTIVE", "INACTIVE"] },
    occurredAt: { type: Date, required: true },
  }).index({ hospitalId: 1, patientId: 1, _id: -1 }),
);
export async function initializePatientModels() {
  await Promise.all([Patient.init(), PatientEvent.init()]);
}
