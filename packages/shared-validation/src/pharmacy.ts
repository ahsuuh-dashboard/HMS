import { z } from "zod";
import { objectIdSchema } from "./auth.js";

export const pharmacyGrants = {
  inventory: ["inventory.view", "inventory.manage"],
  adjustment: ["inventory.view", "inventory.adjust"],
  pharmacist: [
    "inventory.view",
    "pharmacy.dispense",
    "pharmacy.sell",
    "pharmacy.return",
  ],
} as const;
export const pharmacyPermissions = Object.values(pharmacyGrants).flat();
export type PharmacyPermission = (typeof pharmacyPermissions)[number];
const text = (max: number) => z.string().trim().min(1).max(max);
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,47}$/);
export const stockQuantity = z.number().int().min(1).max(1_000_000);
const minor = z.number().int().min(0).max(100_000_000);
export const medicineInput = z.strictObject({
  code,
  genericName: text(100),
  brandName: z.string().trim().max(100),
  strength: text(64),
  unit: text(32),
  prescriptionRequired: z.boolean(),
  lowStock: z.number().int().min(0).max(1_000_000),
  salePriceMinor: minor,
});
export function medicineLabel(medicine: {
  genericName: string;
  brandName: string;
  strength: string;
  unit: string;
}) {
  return [
    medicine.genericName,
    medicine.brandName && "(" + medicine.brandName + ")",
    medicine.strength,
    "· " + medicine.unit,
  ]
    .filter(Boolean)
    .join(" ");
}
export const medicineSchema = medicineInput.extend({
  id: objectIdSchema,
  active: z.boolean(),
  priceCurrency: z.string().length(3),
});
export const medicineSettings = medicineInput
  .pick({ lowStock: true, salePriceMinor: true })
  .extend({ active: z.boolean() });
export const supplierInput = z.strictObject({
  code,
  name: text(160),
  contact: z.string().trim().max(200),
});
export const supplierSchema = supplierInput.extend({
  id: objectIdSchema,
  active: z.boolean(),
});
export const stockBatchSchema = z.object({
  id: objectIdSchema,
  medicineId: objectIdSchema,
  medicineName: z.string(),
  lot: code,
  expiry: z.iso.date(),
  available: z.number().int().nonnegative(),
  quarantined: z.number().int().nonnegative(),
  expired: z.boolean(),
  prescriptionRequired: z.boolean(),
  active: z.boolean(),
});
const operation = z.strictObject({
  key: objectIdSchema,
  quantity: stockQuantity,
});
export const receiveInput = operation.extend({
  medicineId: objectIdSchema,
  supplierId: objectIdSchema,
  lot: code,
  expiry: z.iso.date(),
  purchaseReference: text(100),
  unitCostMinor: minor,
});
export const saleInput = operation.extend({ batchId: objectIdSchema });
export const dispenseInput = saleInput.extend({
  prescriptionId: objectIdSchema,
});
export const returnInput = operation.extend({
  movementId: objectIdSchema,
  reason: text(300),
});
export const adjustmentInput = saleInput.extend({
  direction: z.enum(["ADD", "REMOVE", "REMOVE_QUARANTINE"]),
  reason: text(300),
});
export const stockKinds = [
  "PURCHASE",
  "SALE",
  "DISPENSE",
  "RETURN",
  "ADJUSTMENT",
] as const;
export const stockKind = z.enum(stockKinds);
export type StockKind = z.infer<typeof stockKind>;
export const movementSchema = z.object({
  id: objectIdSchema,
  batchId: objectIdSchema,
  medicineId: objectIdSchema,
  medicineName: z.string(),
  kind: stockKind,
  quantity: stockQuantity,
  availableDelta: z.number().int(),
  quarantineDelta: z.number().int(),
  availableAfter: z.number().int().nonnegative(),
  quarantinedAfter: z.number().int().nonnegative(),
  currency: z.string().optional(),
  unitPriceMinor: z.number().int().optional(),
  lot: code,
  createdAt: z.iso.datetime(),
  returned: z.number().int().nonnegative(),
  supplierId: objectIdSchema.optional(),
  purchaseReference: z.string().optional(),
  reason: z.string().optional(),
  originalId: objectIdSchema.optional(),
  prescriptionId: objectIdSchema.optional(),
});
export const pharmacyPrescription = z.object({
  id: objectIdSchema,
  patientName: z.string(),
  patientNumber: z.string(),
  signer: z.string(),
  signedAt: z.iso.datetime(),
  instructions: z.string(),
  medications: z.array(
    z.object({
      medication: z.string(),
      dose: z.string(),
      route: z.string(),
      frequency: z.string(),
      duration: z.string(),
      instructions: z.string(),
      medicineId: objectIdSchema.optional(),
      quantity: stockQuantity.optional(),
      remaining: z.number().int().nonnegative().optional(),
    }),
  ),
});
export const stockAlert = z.object({
  id: objectIdSchema,
  name: z.string(),
  code,
  available: z.number().int().nonnegative(),
  threshold: z.number().int().nonnegative(),
});
function page<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: objectIdSchema.nullable(),
  });
}
export const medicinePage = page(medicineSchema);
export const supplierPage = page(supplierSchema);
export const stockBatchPage = page(stockBatchSchema);
export const movementPage = page(movementSchema);
export const lowStockPage = page(stockAlert);
export type Medicine = z.infer<typeof medicineSchema>;
export type Supplier = z.infer<typeof supplierSchema>;
export type StockBatch = z.infer<typeof stockBatchSchema>;
export type StockMovement = z.infer<typeof movementSchema>;

export const prescribingCatalog = page(
  z.object({ id: objectIdSchema, code, name: z.string() }),
);
