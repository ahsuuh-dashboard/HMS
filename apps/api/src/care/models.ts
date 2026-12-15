import { Schema, model } from "mongoose";
const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
export const CareAssignment = model(
  "CareAssignment",
  new Schema({
    hospitalId: id,
    encounterId: id,
    membershipId: id,
    active: { type: Boolean, required: true },
    revision: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, encounterId: 1, membershipId: 1 }, { unique: true })
    .index({ hospitalId: 1, membershipId: 1, active: 1, _id: -1 }),
);
export const VitalObservation = model(
  "VitalObservation",
  new Schema({
    hospitalId: id,
    encounterId: id,
    membershipId: id,
    actorId: id,
    key: { type: String, immutable: true, required: true },
    fingerprint: { type: String, immutable: true, required: true },
    recorder: { type: String, immutable: true, required: true },
    recordedAt: { type: Date, immutable: true, required: true },
    values: {
      type: new Schema(
        {
          temperatureC: Number,
          pulseBpm: Number,
          respiratoryRate: Number,
          oxygenPercent: Number,
          systolicMmHg: Number,
          diastolicMmHg: Number,
        },
        { _id: false },
      ),
      immutable: true,
      required: true,
    },
  })
    .index({ hospitalId: 1, encounterId: 1, _id: -1 })
    .index({ hospitalId: 1, membershipId: 1, key: 1 }, { unique: true }),
);
export async function initializeCareModels() {
  await Promise.all([CareAssignment.init(), VitalObservation.init()]);
}
