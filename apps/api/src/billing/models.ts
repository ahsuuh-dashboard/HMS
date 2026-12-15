import { Schema, model } from "mongoose";
import { chargeKind, paymentMethod } from "@medaxis/validation";
const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const text = { type: String, required: true, immutable: true } as const;
const number = { type: Number, required: true, immutable: true } as const;
const record = {
  hospitalId: id,
  actorId: id,
  key: text,
  fingerprint: text,
  createdAt: { type: Date, required: true, immutable: true },
};
const line = new Schema(
  {
    kind: { ...text, enum: chargeKind.options },
    sourceId: id,
    description: text,
    amountMinor: number,
  },
  { _id: false },
);
export const BillingInvoice = model(
  "BillingInvoice",
  new Schema({
    ...record,
    patientId: id,
    patientName: text,
    patientNumber: text,
    currency: text,
    lines: { type: [line], required: true, immutable: true },
    subtotalMinor: number,
    discountMinor: number,
    totalMinor: number,
    paidMinor: { type: Number, required: true, default: 0 },
  })
    .index({ hospitalId: 1, key: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 })
    .index({ hospitalId: 1, patientId: 1, _id: -1 }),
);
export const BillingCharge = model(
  "BillingCharge",
  new Schema({
    hospitalId: id,
    invoiceId: id,
    kind: { ...text, enum: chargeKind.options },
    sourceId: id,
  }).index({ hospitalId: 1, kind: 1, sourceId: 1 }, { unique: true }),
);
const settlement = {
  ...record,
  invoiceId: id,
  amountMinor: number,
  currency: text,
  businessDate: text,
  reference: { type: String, default: "", immutable: true },
};
export const BillingPayment = model(
  "BillingPayment",
  new Schema({
    ...settlement,
    method: { ...text, enum: paymentMethod.options },
    refundedMinor: { type: Number, required: true, default: 0 },
  })
    .index({ hospitalId: 1, key: 1 }, { unique: true })
    .index({ hospitalId: 1, invoiceId: 1, _id: -1 })
    .index({ hospitalId: 1, businessDate: 1 }),
);
export const BillingRefund = model(
  "BillingRefund",
  new Schema({
    ...settlement,
    paymentId: id,
    reason: text,
  })
    .index({ hospitalId: 1, key: 1 }, { unique: true })
    .index({ hospitalId: 1, invoiceId: 1, _id: -1 })
    .index({ hospitalId: 1, businessDate: 1 }),
);
export async function initializeBillingModels() {
  await Promise.all([
    BillingInvoice.init(),
    BillingCharge.init(),
    BillingPayment.init(),
    BillingRefund.init(),
  ]);
}
