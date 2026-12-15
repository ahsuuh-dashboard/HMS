import { createHash } from "node:crypto";
import type { ClientSession, InferSchemaType, Types } from "mongoose";
import type { z } from "zod";
import {
  medicineLabel,
  type adjustmentInput,
  type dispenseInput,
  type receiveInput,
  type returnInput,
  type saleInput,
  type StockKind,
} from "@medaxis/validation";
import { auditTenant, type TenantOperation } from "../auth/tenant-operation.js";
import {
  conflict,
  cursor,
  duplicate,
  localStockSettings,
  missing,
  oid,
  page,
  pageLimit,
  writePharmacy,
} from "./catalog.js";
import { Medicine, StockBatch, StockMovement, Supplier } from "./models.js";
import { effectivePrescription } from "./prescriptions.js";

type Batch = InferSchemaType<typeof StockBatch.schema> & {
  _id: Types.ObjectId;
};
type Movement = InferSchemaType<typeof StockMovement.schema> & {
  _id: Types.ObjectId;
};
type Operation =
  | { kind: "PURCHASE"; input: z.infer<typeof receiveInput> }
  | { kind: "SALE"; input: z.infer<typeof saleInput> }
  | { kind: "DISPENSE"; input: z.infer<typeof dispenseInput> }
  | { kind: "RETURN"; input: z.infer<typeof returnInput> }
  | { kind: "ADJUSTMENT"; input: z.infer<typeof adjustmentInput> };
const batchCap = 1_000_000_000;
const stringId = (value?: Types.ObjectId | null) => value?.toString();
function move(row: Movement, returned: number) {
  return {
    id: String(row._id),
    batchId: String(row.batchId),
    medicineId: String(row.medicineId),
    medicineName: row.medicineName,
    kind: row.kind,
    quantity: row.quantity,
    availableDelta: row.availableDelta,
    quarantineDelta: row.quarantineDelta,
    availableAfter: row.availableAfter,
    quarantinedAfter: row.quarantinedAfter,
    createdAt: row.createdAt.toISOString(),
    lot: row.lot,
    currency: row.currency ?? undefined,
    unitPriceMinor: row.unitPriceMinor ?? undefined,
    returned,
    supplierId: stringId(row.supplierId),
    purchaseReference: row.purchaseReference ?? undefined,
    reason: row.reason ?? undefined,
    originalId: stringId(row.originalId),
    prescriptionId: stringId(row.prescriptionId),
  };
}

async function returnedTotals(
  hospitalId: Types.ObjectId,
  ids: Types.ObjectId[],
  session: ClientSession | null = null,
) {
  if (!ids.length) return new Map<string, number>();
  const rows = await StockMovement.aggregate<{
    _id: Types.ObjectId;
    quantity: number;
  }>([
    { $match: { hospitalId, originalId: { $in: ids }, kind: "RETURN" } },
    { $group: { _id: "$originalId", quantity: { $sum: "$quantity" } } },
  ]).session(session);
  return new Map(rows.map(({ _id, quantity }) => [String(_id), quantity]));
}

export async function movements(
  access: TenantOperation,
  query: {
    after?: string | undefined;
    kind?: StockKind | undefined;
    batchId?: string | undefined;
  },
) {
  const { hospitalId } = access.tenant;
  const rows = await StockMovement.find({
    hospitalId,
    ...cursor(query.after),
    ...(query.kind ? { kind: query.kind } : {}),
    ...(query.batchId ? { batchId: oid(query.batchId) } : {}),
  })
    .sort({ _id: -1 })
    .limit(pageLimit)
    .lean();
  const totals = await returnedTotals(
    hospitalId,
    rows
      .filter((row) => row.kind === "SALE" || row.kind === "DISPENSE")
      .map((row) => row._id),
  );
  if (rows.length)
    await auditTenant(
      access,
      access.tenant.membershipId,
      "PHARMACY_LEDGER_VIEWED",
    );
  return page(rows, (row) => move(row, totals.get(String(row._id)) ?? 0));
}
export async function batches(
  access: TenantOperation,
  query: {
    after?: string | undefined;
    expired?: boolean | undefined;
    medicineId?: string | undefined;
  },
) {
  const { hospitalId } = access.tenant;
  const { date } = await localStockSettings(hospitalId);
  const rows = await StockBatch.find({
    hospitalId,
    ...cursor(query.after),
    ...(query.medicineId ? { medicineId: oid(query.medicineId) } : {}),
    ...(query.expired
      ? {
          expiry: { $lt: date },
          $or: [{ available: { $gt: 0 } }, { quarantined: { $gt: 0 } }],
        }
      : {}),
  })
    .sort({ _id: -1 })
    .limit(pageLimit)
    .lean();
  const medicines = await Medicine.find({
    hospitalId,
    _id: { $in: rows.map((row) => row.medicineId) },
  })
    .select("genericName brandName strength unit prescriptionRequired active")
    .lean();
  const catalog = new Map(medicines.map((row) => [String(row._id), row]));
  return page(rows, (row) => {
    const product = catalog.get(String(row.medicineId));
    return {
      id: String(row._id),
      medicineId: String(row.medicineId),
      medicineName: product
        ? medicineLabel(product)
        : "Catalog item unavailable",
      prescriptionRequired: product?.prescriptionRequired ?? true,
      active: product?.active ?? false,
      lot: row.lot,
      expiry: row.expiry,
      available: row.available,
      quarantined: row.quarantined,
      expired: row.expiry < date,
    };
  });
}

async function receivingBatch(
  access: TenantOperation,
  input: z.infer<typeof receiveInput>,
  date: string,
  session: ClientSession,
) {
  const { hospitalId } = access.tenant;
  if (input.expiry < date)
    throw conflict("Expired batches cannot be received.");
  const supplier = await Supplier.updateOne(
    { _id: oid(input.supplierId), hospitalId, active: true },
    { $inc: { stockVersion: 1 } },
    { session },
  );
  if (!supplier.matchedCount) throw missing();
  const filter = {
    hospitalId,
    medicineId: oid(input.medicineId),
    lot: input.lot,
  };
  const previous = await StockBatch.findOne(filter).session(session).lean();
  if (previous) {
    if (previous.expiry !== input.expiry)
      throw conflict("This batch number has a different expiry date.");
    return previous;
  }
  return new StockBatch({ ...filter, expiry: input.expiry }).save({ session });
}

async function targetBatch(
  access: TenantOperation,
  operation: Operation,
  date: string,
  session: ClientSession,
): Promise<{ batch: Batch; original?: Movement }> {
  const { hospitalId } = access.tenant;
  if (operation.kind === "PURCHASE")
    return {
      batch: await receivingBatch(access, operation.input, date, session),
    };
  if (operation.kind === "RETURN") {
    const original = await StockMovement.findOne({
      hospitalId,
      _id: oid(operation.input.movementId),
      kind: { $in: ["SALE", "DISPENSE"] },
    })
      .session(session)
      .lean();
    if (!original) throw missing();
    const batch = await StockBatch.findOne({
      hospitalId,
      _id: original.batchId,
    })
      .session(session)
      .lean();
    if (!batch) throw missing();
    return { batch, original };
  }
  const batch = await StockBatch.findOne({
    hospitalId,
    _id: oid(operation.input.batchId),
  })
    .session(session)
    .lean();
  if (!batch) throw missing();
  return { batch };
}

export async function postMovement(
  access: TenantOperation,
  operation: Operation,
) {
  const { hospitalId, membershipId, userId } = access.tenant;
  const { quantity } = operation.input;
  const key = {
    hospitalId,
    membershipId,
    key: operation.input.key.toLowerCase(),
  };
  const digest = createHash("sha256")
    .update(JSON.stringify(operation))
    .digest("hex");
  const commit = () =>
    writePharmacy(access, async (session) => {
      const existing = await StockMovement.findOne(key)
        .select("+digest")
        .session(session)
        .lean();
      if (existing) {
        if (existing.digest !== digest)
          throw conflict(
            "This request key was already used for another stock movement.",
          );
        const totals = await returnedTotals(
          hospitalId,
          [existing._id],
          session,
        );
        return move(existing, totals.get(String(existing._id)) ?? 0);
      }
      const { date, now, currency } = await localStockSettings(
        hospitalId,
        session,
      );
      const { batch, original } = await targetBatch(
        access,
        operation,
        date,
        session,
      );
      const requiresActive =
        operation.kind === "PURCHASE" ||
        operation.kind === "SALE" ||
        operation.kind === "DISPENSE";
      const product = await Medicine.findOneAndUpdate(
        {
          hospitalId,
          _id: batch.medicineId,
          ...(requiresActive ? { active: true } : {}),
        },
        { $inc: { stockVersion: 1 } },
        { session },
      ).lean();
      if (!product) throw missing();
      const expired = batch.expiry < date;
      let availableDelta = -quantity,
        quarantineDelta = 0;
      let details: Partial<Movement> = {};
      switch (operation.kind) {
        case "PURCHASE":
          availableDelta = quantity;
          details = {
            supplierId: oid(operation.input.supplierId),
            purchaseReference: operation.input.purchaseReference,
            unitPriceMinor: operation.input.unitCostMinor,
            currency,
          };
          break;
        case "SALE":
          if (product.prescriptionRequired)
            throw conflict("This product requires a signed prescription.");
          break;
        case "DISPENSE": {
          const prescriptionId = oid(operation.input.prescriptionId);
          const prescription = await effectivePrescription(
            access,
            prescriptionId,
            session,
          );
          const line = prescription.medications.find(
            (item) =>
              "medicineId" in item &&
              item.medicineId.toLowerCase() === String(product._id),
          );
          if (!line || !("remaining" in line) || line.remaining < quantity)
            throw conflict(
              "The signed prescription does not authorize that product and quantity.",
            );
          details = { prescriptionId, prescriptionRoot: prescription.root };
          break;
        }
        case "RETURN": {
          if (!original) throw missing();
          const totals = await returnedTotals(
            hospitalId,
            [original._id],
            session,
          );
          if (
            (totals.get(String(original._id)) ?? 0) + quantity >
            original.quantity
          )
            throw conflict(
              "The return exceeds the remaining quantity on the original issue.",
            );
          availableDelta = 0;
          quarantineDelta = quantity;
          details = {
            originalId: original._id,
            reason: operation.input.reason,
          };
          break;
        }
        case "ADJUSTMENT":
          availableDelta =
            operation.input.direction === "ADD"
              ? quantity
              : operation.input.direction === "REMOVE"
                ? -quantity
                : 0;
          quarantineDelta =
            operation.input.direction === "REMOVE_QUARANTINE" ? -quantity : 0;
          if (availableDelta > 0 && (expired || !product.active))
            throw conflict(
              "Only active, unexpired products can receive positive adjustments.",
            );
          details = { reason: operation.input.reason };
          break;
      }
      if (operation.kind === "SALE" || operation.kind === "DISPENSE") {
        if (expired) throw conflict("This batch has expired.");
        if (product.priceCurrency !== currency)
          throw conflict(
            "Update the catalog price to the hospital's current currency before issuing stock.",
          );
        details = {
          ...details,
          currency,
          unitPriceMinor: product.salePriceMinor,
        };
      }
      const availableAfter = batch.available + availableDelta;
      const quarantinedAfter = batch.quarantined + quarantineDelta;
      if (availableAfter < 0)
        throw conflict("The batch has insufficient available stock.");
      if (quarantinedAfter < 0)
        throw conflict("The batch has insufficient quarantined stock.");
      if (availableAfter > batchCap || quarantinedAfter > batchCap)
        throw conflict("The batch stock limit would be exceeded.");
      const updated = await StockBatch.updateOne(
        {
          hospitalId,
          _id: batch._id,
          available: batch.available,
          quarantined: batch.quarantined,
        },
        { $inc: { available: availableDelta, quarantined: quarantineDelta } },
        { session },
      );
      if (!updated.matchedCount)
        throw conflict("Stock changed. Refresh and try again.");
      const row = await new StockMovement({
        ...key,
        digest,
        actorId: userId,
        batchId: batch._id,
        medicineId: product._id,
        medicineName: medicineLabel(product),
        lot: batch.lot,
        kind: operation.kind,
        quantity,
        availableDelta,
        quarantineDelta,
        availableAfter,
        quarantinedAfter,
        createdAt: now,
        ...details,
      }).save({ session });
      await auditTenant(access, row._id, "PHARMACY_" + operation.kind, session);
      return move(row, 0);
    });
  try {
    return await commit();
  } catch (error) {
    if (duplicate(error)) return commit();
    throw error;
  }
}
