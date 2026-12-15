import { Schema, model } from "mongoose";
import { stockKinds } from "@medaxis/validation";

const id = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const immutableText = {
  type: String,
  required: true,
  immutable: true,
} as const;
export const Medicine = model(
  "Medicine",
  new Schema({
    hospitalId: id,
    code: immutableText,
    genericName: immutableText,
    brandName: { type: String, default: "", immutable: true },
    strength: immutableText,
    unit: immutableText,
    prescriptionRequired: { type: Boolean, required: true, immutable: true },
    salePriceMinor: { type: Number, required: true },
    priceCurrency: { type: String, required: true },
    lowStock: { type: Number, required: true },
    active: { type: Boolean, default: true, required: true },
    stockVersion: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, code: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 }),
);
export const Supplier = model(
  "Supplier",
  new Schema({
    hospitalId: id,
    code: immutableText,
    name: { type: String, required: true },
    contact: { type: String, default: "" },
    active: { type: Boolean, default: true, required: true },
    stockVersion: { type: Number, default: 0, select: false },
  })
    .index({ hospitalId: 1, code: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 }),
);
export const StockBatch = model(
  "StockBatch",
  new Schema({
    hospitalId: id,
    medicineId: id,
    lot: immutableText,
    expiry: immutableText,
    available: { type: Number, required: true, default: 0 },
    quarantined: { type: Number, required: true, default: 0 },
  })
    .index({ hospitalId: 1, medicineId: 1, lot: 1 }, { unique: true })
    .index({ hospitalId: 1, medicineId: 1, expiry: 1 })
    .index({ hospitalId: 1, expiry: 1, _id: -1 })
    .index({ hospitalId: 1, _id: -1 }),
);
export const StockMovement = model(
  "StockMovement",
  new Schema({
    hospitalId: id,
    actorId: id,
    membershipId: id,
    batchId: id,
    medicineId: id,
    medicineName: immutableText,
    lot: immutableText,
    kind: { type: String, enum: stockKinds, required: true, immutable: true },
    key: { ...immutableText, select: false },
    digest: { ...immutableText, select: false },
    quantity: { type: Number, required: true, immutable: true },
    availableDelta: { type: Number, required: true, immutable: true },
    quarantineDelta: { type: Number, required: true, immutable: true },
    availableAfter: { type: Number, required: true, immutable: true },
    quarantinedAfter: { type: Number, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
    currency: { type: String, immutable: true },
    unitPriceMinor: { type: Number, immutable: true },
    supplierId: { type: Schema.Types.ObjectId, immutable: true },
    purchaseReference: { type: String, immutable: true },
    reason: { type: String, immutable: true },
    originalId: { type: Schema.Types.ObjectId, immutable: true },
    prescriptionId: { type: Schema.Types.ObjectId, immutable: true },
    prescriptionRoot: { type: Schema.Types.ObjectId, immutable: true },
  })
    .index({ hospitalId: 1, membershipId: 1, key: 1 }, { unique: true })
    .index({ hospitalId: 1, _id: -1 })
    .index({ hospitalId: 1, kind: 1, _id: -1 })
    .index({ hospitalId: 1, batchId: 1, _id: -1 })
    .index({ hospitalId: 1, originalId: 1, kind: 1 })
    .index({ hospitalId: 1, prescriptionRoot: 1, kind: 1, medicineId: 1 }),
);
export const PharmacyAccess = model(
  "PharmacyAccess",
  new Schema({
    hospitalId: id,
    membershipId: id,
    userId: id,
    permissions: { type: [String], required: true },
    useVersion: { type: Number, default: 0, select: false },
  }).index({ hospitalId: 1, membershipId: 1 }, { unique: true }),
);

export async function initializePharmacyModels() {
  await Promise.all([
    Medicine.init(),
    Supplier.init(),
    StockBatch.init(),
    StockMovement.init(),
    PharmacyAccess.init(),
  ]);
}
