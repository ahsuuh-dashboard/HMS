import { Schema, model } from "mongoose";
const hospitalId = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const key = { type: String, required: true, trim: true } as const;
export const Department = model(
  "Department",
  new Schema(
    {
      hospitalId,
      name: key,
      nameKey: key,
    },
    { timestamps: true },
  ).index({ hospitalId: 1, nameKey: 1 }, { unique: true }),
);
export const StaffProfile = model(
  "StaffProfile",
  new Schema(
    {
      hospitalId,
      membershipId: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      displayName: key,
      email: { ...key, immutable: true },
      jobTitle: key,
      kind: { type: String, enum: ["DOCTOR", "STAFF"], required: true },
      departmentId: { type: Schema.Types.ObjectId, default: null },
    },
    { timestamps: true },
  ).index({ hospitalId: 1, membershipId: 1 }, { unique: true }),
);
export const StaffInvitation = model(
  "StaffInvitation",
  new Schema(
    {
      hospitalId,
      membershipId: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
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
  ).index({ hospitalId: 1, membershipId: 1 }, { unique: true }),
);
export async function initializeWorkforceModels() {
  await Promise.all([
    Department.init(),
    StaffProfile.init(),
    StaffInvitation.init(),
  ]);
}
