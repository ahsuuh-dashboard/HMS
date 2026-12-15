import { Schema, model } from "mongoose";
import { notificationKinds } from "@medaxis/validation";
const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const text = { type: String, required: true, immutable: true } as const;

export const NotificationJob = model(
  "NotificationJob",
  new Schema({
    hospitalId: id,
    dueAt: { type: Date, required: true },
    completedThrough: { type: Date, required: true },
    claimedUntil: Date,
    claim: String,
    failures: { type: Number, default: 0, required: true },
  })
    .index({ hospitalId: 1 }, { unique: true })
    .index({ dueAt: 1 }),
);
export const Notification = model(
  "Notification",
  new Schema({
    hospitalId: id,
    recipientId: id,
    membershipId: { type: Schema.Types.ObjectId, immutable: true },
    scope: { ...text, enum: ["TENANT", "PLATFORM"] },
    key: text,
    kind: { ...text, enum: notificationKinds.options },
    permission: text,
    hospitalName: text,
    message: text,
    createdAt: { type: Date, required: true, immutable: true },
    readAt: Date,
  })
    .index(
      { hospitalId: 1, recipientId: 1, scope: 1, key: 1 },
      { unique: true },
    )
    .index({
      hospitalId: 1,
      membershipId: 1,
      recipientId: 1,
      scope: 1,
      _id: -1,
    })
    .index({ recipientId: 1, scope: 1, _id: -1 }),
);
export async function initializeReportingModels() {
  await Promise.all([NotificationJob.init(), Notification.init()]);
}
