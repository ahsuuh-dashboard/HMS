import { Types, type ClientSession, type InferSchemaType } from "mongoose";
import {
  medicineLabel,
  type medicineInput,
  type medicineSettings,
  type supplierInput,
} from "@medaxis/validation";
import type { z } from "zod";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import { HospitalSettings } from "../hospitals/models.js";
import { Medicine, PharmacyAccess, StockBatch, Supplier } from "./models.js";

export const oid = (id: string) => new Types.ObjectId(id);
const pageSize = 25;
export const missing = () =>
  new HttpError(
    404,
    "PHARMACY_NOT_FOUND",
    "The requested pharmacy record is unavailable.",
  );
export const conflict = (message: string) =>
  new HttpError(409, "STOCK_CONFLICT", message);
export const duplicate = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === 11000;
export const cursor = (after?: string) =>
  after ? { _id: { $lt: oid(after) } } : {};
export function page<T extends { _id: Types.ObjectId }, R>(
  rows: T[],
  format: (row: T) => R,
) {
  return {
    items: rows.slice(0, pageSize).map(format),
    nextCursor:
      rows.length > pageSize
        ? (rows[pageSize - 1]?._id.toString() ?? null)
        : null,
  };
}
export const pageLimit = pageSize + 1;

export async function localStockSettings(
  hospitalId: Types.ObjectId,
  session: ClientSession | null = null,
) {
  const settings = await HospitalSettings.findOne({ hospitalId })
    .select("currency timeZone")
    .session(session)
    .lean();
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: settings?.timeZone ?? "UTC",
  }).format(now);
  return { date, now, currency: settings?.currency ?? "USD" };
}

export function writePharmacy<T>(
  access: TenantOperation,
  action: (session: ClientSession) => Promise<T>,
) {
  return writeTenant(access, async (session) => {
    const { hospitalId, membershipId, userId } = access.tenant;
    const lock = await PharmacyAccess.updateOne(
      { hospitalId, membershipId, userId, permissions: access.permission },
      { $inc: { useVersion: 1 } },
      { session },
    );
    if (!lock.matchedCount)
      throw new HttpError(
        403,
        "FORBIDDEN",
        "An active pharmacy grant is required.",
      );
    return action(session);
  });
}

type MedicineRow = InferSchemaType<typeof Medicine.schema> & {
  _id: Types.ObjectId;
};
type SupplierRow = InferSchemaType<typeof Supplier.schema> & {
  _id: Types.ObjectId;
};
export function medicine(row: MedicineRow) {
  const {
    code,
    genericName,
    brandName,
    strength,
    unit,
    prescriptionRequired,
    lowStock,
    salePriceMinor,
    priceCurrency,
    active,
  } = row;
  return {
    id: String(row._id),
    code,
    genericName,
    brandName,
    strength,
    unit,
    prescriptionRequired,
    lowStock,
    salePriceMinor,
    priceCurrency,
    active,
  };
}
function supplier(row: SupplierRow) {
  const { code, name, contact, active } = row;
  return { id: String(row._id), code, name, contact, active };
}
export async function listMedicines(
  access: TenantOperation,
  after?: string,
  activeOnly = false,
) {
  const rows = await Medicine.find({
    hospitalId: access.tenant.hospitalId,
    ...cursor(after),
    ...(activeOnly ? { active: true } : {}),
  })
    .sort({ _id: -1 })
    .limit(pageLimit)
    .lean();
  return activeOnly
    ? page(rows, (row) => ({
        id: String(row._id),
        code: row.code,
        name: medicineLabel(row),
      }))
    : page(rows, medicine);
}
export async function listSuppliers(access: TenantOperation, after?: string) {
  const rows = await Supplier.find({
    hospitalId: access.tenant.hospitalId,
    ...cursor(after),
  })
    .sort({ _id: -1 })
    .limit(pageLimit)
    .lean();
  return page(rows, supplier);
}
export async function addMedicine(
  access: TenantOperation,
  input: z.infer<typeof medicineInput>,
) {
  try {
    return await writePharmacy(access, async (session) => {
      const { hospitalId } = access.tenant;
      const { currency } = await localStockSettings(hospitalId, session);
      const row = await new Medicine({
        hospitalId,
        ...input,
        priceCurrency: currency,
      }).save({ session });
      await auditTenant(access, row._id, "PHARMACY_MEDICINE_CREATED", session);
      return medicine(row);
    });
  } catch (error) {
    if (duplicate(error))
      throw conflict("That medicine code is already in use.");
    throw error;
  }
}
export function changeMedicine(
  access: TenantOperation,
  id: Types.ObjectId,
  input: z.infer<typeof medicineSettings>,
) {
  return writePharmacy(access, async (session) => {
    const { hospitalId } = access.tenant;
    const { currency } = await localStockSettings(hospitalId, session);
    const row = await Medicine.findOneAndUpdate(
      { hospitalId, _id: id },
      { $set: { ...input, priceCurrency: currency } },
      { returnDocument: "after", session },
    );
    if (!row) throw missing();
    await auditTenant(access, id, "PHARMACY_MEDICINE_UPDATED", session);
    return medicine(row);
  });
}
export async function saveSupplier(
  access: TenantOperation,
  input: z.infer<typeof supplierInput>,
  update?: { id: Types.ObjectId; active: boolean },
) {
  try {
    return await writePharmacy(access, async (session) => {
      const { hospitalId } = access.tenant;
      const row = update
        ? await Supplier.findOneAndUpdate(
            { hospitalId, _id: update.id, code: input.code },
            {
              $set: {
                name: input.name,
                contact: input.contact,
                active: update.active,
              },
            },
            { returnDocument: "after", session },
          )
        : await new Supplier({ hospitalId, ...input }).save({ session });
      if (!row) throw missing();
      await auditTenant(
        access,
        row._id,
        update ? "PHARMACY_SUPPLIER_UPDATED" : "PHARMACY_SUPPLIER_CREATED",
        session,
      );
      return supplier(row);
    });
  } catch (error) {
    if (duplicate(error))
      throw conflict("That supplier code is already in use.");
    throw error;
  }
}
export async function lowStock(access: TenantOperation, after?: string) {
  const { hospitalId } = access.tenant;
  const { date } = await localStockSettings(hospitalId);
  const rows = await Medicine.aggregate<MedicineRow & { available: number }>([
    { $match: { hospitalId, active: true, ...cursor(after) } },
    { $sort: { _id: -1 } },
    {
      $lookup: {
        from: StockBatch.collection.name,
        localField: "_id",
        foreignField: "medicineId",
        pipeline: [
          { $match: { hospitalId, expiry: { $gte: date } } },
          { $group: { _id: null, quantity: { $sum: "$available" } } },
        ],
        as: "totals",
      },
    },
    { $set: { available: { $ifNull: [{ $first: "$totals.quantity" }, 0] } } },
    { $match: { $expr: { $lte: ["$available", "$lowStock"] } } },
    { $limit: pageLimit },
  ]);
  return page(rows, (row) => ({
    id: String(row._id),
    name: medicineLabel(row),
    code: row.code,
    available: row.available,
    threshold: row.lowStock,
  }));
}
