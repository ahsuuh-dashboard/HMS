import { Schema, model } from "mongoose";
const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const text = { type: String, required: true, immutable: true } as const;
export const Passkey = model(
  "Passkey",
  new Schema({
    userId: id,
    credentialId: text,
    publicKey: { type: Buffer, required: true, immutable: true },
    counter: { type: Number, required: true },
    createdAt: { type: Date, required: true, immutable: true },
  })
    .index({ credentialId: 1 }, { unique: true })
    .index({ userId: 1 }),
);
export const PasskeyChallenge = model(
  "PasskeyChallenge",
  new Schema({
    userId: id,
    sessionId: id,
    sessionDigest: text,
    challenge: text,
    ticketDigest: text,
    mode: { ...text, enum: ["REGISTER", "VERIFY"] },
    voucherDigest: String,
    expiresAt: { type: Date, required: true },
  })
    .index({ ticketDigest: 1 }, { unique: true })
    .index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
);
export const PasskeyVoucher = model(
  "PasskeyVoucher",
  new Schema({
    userId: id,
    codeDigest: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true },
  })
    .index({ userId: 1 }, { unique: true })
    .index({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
);
export async function initializePasskeys() {
  await Promise.all([
    Passkey.init(),
    PasskeyChallenge.init(),
    PasskeyVoucher.init(),
  ]);
}
