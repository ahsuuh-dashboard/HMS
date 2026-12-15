import { Schema, model } from "mongoose";
const hospitalId = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
export const HospitalSettings = model(
  "HospitalSettings",
  new Schema(
    {
      hospitalId: { ...hospitalId, unique: true },
      timeZone: { type: String, required: true },
      locale: { type: String, required: true },
      currency: { type: String, required: true },
    },
    { timestamps: true },
  ),
);
export const InitialAdminInvite = model(
  "InitialAdminInvite",
  new Schema(
    {
      hospitalId: { ...hospitalId, unique: true },
      userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
      membershipId: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      tokenDigest: {
        type: String,
        required: true,
        unique: true,
        select: false,
      },
      expiresAt: { type: Date, required: true },
      acceptedAt: Date,
    },
    { timestamps: true },
  ),
);
export const HospitalOnboarding = model(
  "HospitalOnboarding",
  new Schema({
    hospitalId,
    actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    key: { type: String, required: true, immutable: true },
    fingerprint: { type: String, required: true, immutable: true },
  }).index({ actorId: 1, key: 1 }, { unique: true }),
);
export async function initializeHospitalModels() {
  await Promise.all([
    HospitalSettings.init(),
    InitialAdminInvite.init(),
    HospitalOnboarding.init(),
  ]);
}
