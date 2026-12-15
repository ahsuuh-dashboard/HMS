import { createHash } from "node:crypto";
import {
  Types,
  type ClientSession,
  type InferSchemaType,
  type PipelineStage,
} from "mongoose";
import type { z } from "zod";
import type {
  invoiceInput,
  paymentInput,
  refundInput,
} from "@medaxis/validation";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { ClinicalEntry, Encounter } from "../clinical/models.js";
import { HttpError } from "../http-error.js";
import { LabOrder } from "../laboratory/models.js";
import { Patient } from "../patients/models.js";
import { localStockSettings } from "../pharmacy/catalog.js";
import { StockMovement } from "../pharmacy/models.js";
import { AppointmentRecord } from "../scheduling/models.js";
import {
  BillingCharge,
  BillingInvoice,
  BillingPayment,
  BillingRefund,
} from "./models.js";

const limit = 25;
const max = 1_000_000_000_000;
export const oid = (value: string) => new Types.ObjectId(value);
const missing = () =>
  new HttpError(
    404,
    "BILLING_NOT_FOUND",
    "The requested billing record is unavailable.",
  );
const conflict = (message: string) =>
  new HttpError(409, "BILLING_CONFLICT", message);
const duplicate = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === 11000;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cursor = (after?: string) => (after ? { _id: { $lt: oid(after) } } : {});
function page<T extends { _id: Types.ObjectId }, R>(
  rows: T[],
  project: (row: T) => R,
) {
  return {
    items: rows.slice(0, limit).map(project),
    nextCursor:
      rows.length > limit ? (rows[limit - 1]?._id.toString() ?? null) : null,
  };
}
type Stored<M> = M & { _id: Types.ObjectId };
type Invoice = Stored<InferSchemaType<typeof BillingInvoice.schema>>;
type Payment = Stored<InferSchemaType<typeof BillingPayment.schema>>;
type Refund = Stored<InferSchemaType<typeof BillingRefund.schema>>;
function invoice(row: Invoice) {
  return {
    id: String(row._id),
    patientId: String(row.patientId),
    patientName: row.patientName,
    patientNumber: row.patientNumber,
    currency: row.currency,
    createdAt: row.createdAt.toISOString(),
    subtotalMinor: row.subtotalMinor,
    totalMinor: row.totalMinor,
    discountMinor: row.discountMinor,
    paidMinor: row.paidMinor,
    balanceMinor: row.totalMinor - row.paidMinor,
    lines: row.lines.map(({ kind, sourceId, description, amountMinor }) => ({
      kind,
      sourceId: String(sourceId),
      description,
      amountMinor,
    })),
  };
}
function payment(row: Payment) {
  return {
    id: String(row._id),
    invoiceId: String(row.invoiceId),
    method: row.method,
    amountMinor: row.amountMinor,
    refundedMinor: row.refundedMinor,
    reference: row.reference,
    createdAt: row.createdAt.toISOString(),
  };
}
function refund(row: Refund) {
  return {
    id: String(row._id),
    invoiceId: String(row.invoiceId),
    paymentId: String(row.paymentId),
    amountMinor: row.amountMinor,
    reason: row.reason,
    reference: row.reference,
    createdAt: row.createdAt.toISOString(),
  };
}
function same(actual: string, expected: string) {
  if (actual !== expected)
    throw conflict(
      "This request key was already used for a different billing operation.",
    );
}

type Line = z.infer<typeof invoiceInput>["lines"][number];
async function charge(
  hospitalId: Types.ObjectId,
  patientId: Types.ObjectId,
  line: Line,
  currency: string,
  session: ClientSession,
) {
  const sourceId = oid(line.sourceId);
  const source = { _id: sourceId, hospitalId };
  if (line.kind === "MEDICINE") {
    const movement = await StockMovement.findOne({
      ...source,
      kind: "DISPENSE",
    })
      .session(session)
      .lean();
    if (!movement?.prescriptionId) throw missing();
    const prescription = await ClinicalEntry.findOne({
      hospitalId,
      _id: movement.prescriptionId,
      kind: "PRESCRIPTION",
    })
      .select("encounterId")
      .session(session)
      .lean();
    if (
      !prescription ||
      !(await Encounter.exists({
        hospitalId,
        patientId,
        _id: prescription.encounterId,
      }).session(session))
    )
      throw missing();
    if (
      movement.currency !== currency ||
      typeof movement.unitPriceMinor !== "number"
    )
      throw conflict(
        "The dispensing currency must match the invoice currency.",
      );
    if (line.amountMinor !== undefined)
      throw conflict("Medicine charges use the recorded dispensing price.");
    return {
      kind: line.kind,
      sourceId,
      description: movement.medicineName,
      amountMinor: movement.quantity * movement.unitPriceMinor,
    };
  }
  if (line.amountMinor === undefined)
    throw conflict(
      "Enter a charge amount for each consultation and lab service.",
    );
  if (line.kind === "CONSULTATION") {
    if (
      !(await AppointmentRecord.exists({
        ...source,
        patientId,
        status: "COMPLETED",
      }).session(session))
    )
      throw missing();
    return {
      kind: line.kind,
      sourceId,
      description: "Consultation",
      amountMinor: line.amountMinor,
    };
  }
  const order = await LabOrder.findOne({
    ...source,
    patientId,
    stage: "FINALIZED",
  })
    .select("test.name")
    .session(session)
    .lean();
  if (!order) throw missing();
  return {
    kind: line.kind,
    sourceId,
    description: order.test.name,
    amountMinor: line.amountMinor,
  };
}

export async function issue(
  access: TenantOperation,
  input: z.infer<typeof invoiceInput>,
) {
  const { hospitalId, userId: actorId } = access.tenant;
  const filter = { hospitalId, key: input.key.toLowerCase() };
  const fingerprint = digest(input);
  const patientId = oid(input.patientId);
  try {
    return await writeTenant(access, async (session) => {
      const prior = await BillingInvoice.findOne(filter)
        .session(session)
        .lean();
      if (prior) {
        same(prior.fingerprint, fingerprint);
        return invoice(prior);
      }
      const patient = await Patient.findOne({ hospitalId, _id: patientId })
        .select("fullName patientNumber")
        .session(session)
        .lean();
      if (!patient) throw missing();
      const { currency, now } = await localStockSettings(hospitalId, session);
      const lines = [];
      for (const line of input.lines)
        lines.push(
          await charge(hospitalId, patientId, line, currency, session),
        );
      const subtotalMinor = lines.reduce(
        (sum, line) => sum + line.amountMinor,
        0,
      );
      if (subtotalMinor > max || input.discountMinor > subtotalMinor)
        throw conflict("Check the invoice total and discount.");
      const row = await new BillingInvoice({
        ...filter,
        fingerprint,
        actorId,
        patientId,
        currency,
        lines,
        patientName: patient.fullName,
        patientNumber: patient.patientNumber,
        subtotalMinor,
        discountMinor: input.discountMinor,
        totalMinor: subtotalMinor - input.discountMinor,
        createdAt: now,
      }).save({ session });
      await BillingCharge.insertMany(
        lines.map(({ sourceId, kind }) => ({
          hospitalId,
          invoiceId: row._id,
          sourceId,
          kind,
        })),
        { session },
      );
      await auditTenant(access, row._id, "BILLING_INVOICE_ISSUED", session);
      return invoice(row);
    });
  } catch (error) {
    if (!duplicate(error)) throw error;
    const prior = await BillingInvoice.findOne(filter).lean();
    if (prior) {
      same(prior.fingerprint, fingerprint);
      return invoice(prior);
    }
    throw conflict("A service can only be invoiced once.");
  }
}
async function changeBalance(
  hospitalId: Types.ObjectId,
  id: Types.ObjectId,
  delta: number,
  session: ClientSession,
) {
  const row = await BillingInvoice.findOne({ hospitalId, _id: id })
    .session(session)
    .lean();
  if (!row) throw missing();
  const net = row.paidMinor + delta;
  if (net < 0 || net > row.totalMinor)
    throw conflict("The amount exceeds the available invoice balance.");
  const updated = await BillingInvoice.updateOne(
    { hospitalId, _id: id, paidMinor: row.paidMinor },
    { $inc: { paidMinor: delta } },
    { session },
  );
  if (!updated.matchedCount)
    throw conflict("The balance changed. Refresh and retry.");
  return row;
}

export async function recordPayment(
  access: TenantOperation,
  id: Types.ObjectId,
  input: z.infer<typeof paymentInput>,
) {
  const { hospitalId, userId: actorId } = access.tenant;
  const filter = { hospitalId, key: input.key.toLowerCase() };
  const fingerprint = digest({ id, input });
  try {
    return await writeTenant(access, async (session) => {
      const prior = await BillingPayment.findOne(filter)
        .session(session)
        .lean();
      if (prior) {
        same(prior.fingerprint, fingerprint);
        return payment(prior);
      }
      const target = await changeBalance(
        hospitalId,
        id,
        input.amountMinor,
        session,
      );
      const { now, date } = await localStockSettings(hospitalId, session);
      const row = await new BillingPayment({
        ...filter,
        fingerprint,
        actorId,
        invoiceId: id,
        method: input.method,
        amountMinor: input.amountMinor,
        reference: input.reference,
        createdAt: now,
        businessDate: date,
        currency: target.currency,
      }).save({ session });
      await auditTenant(access, row._id, "BILLING_PAYMENT_RECORDED", session);
      return payment(row);
    });
  } catch (error) {
    if (!duplicate(error)) throw error;
    const prior = await BillingPayment.findOne(filter).lean();
    if (!prior) throw error;
    same(prior.fingerprint, fingerprint);
    return payment(prior);
  }
}

export async function recordRefund(
  access: TenantOperation,
  id: Types.ObjectId,
  input: z.infer<typeof refundInput>,
) {
  const { hospitalId, userId: actorId } = access.tenant;
  const filter = { hospitalId, key: input.key.toLowerCase() };
  const fingerprint = digest({ id, input });
  try {
    return await writeTenant(access, async (session) => {
      const prior = await BillingRefund.findOne(filter).session(session).lean();
      if (prior) {
        same(prior.fingerprint, fingerprint);
        return refund(prior);
      }
      const target = await changeBalance(
        hospitalId,
        id,
        -input.amountMinor,
        session,
      );
      const paymentId = oid(input.paymentId);
      const original = await BillingPayment.findOne({
        hospitalId,
        invoiceId: id,
        _id: paymentId,
      })
        .session(session)
        .lean();
      if (!original) throw missing();
      if (original.refundedMinor + input.amountMinor > original.amountMinor)
        throw conflict(
          "The refund exceeds the remaining amount on this payment.",
        );
      await BillingPayment.updateOne(
        { hospitalId, invoiceId: id, _id: paymentId },
        { $inc: { refundedMinor: input.amountMinor } },
        { session },
      );
      const { now, date } = await localStockSettings(hospitalId, session);
      const row = await new BillingRefund({
        ...filter,
        fingerprint,
        actorId,
        invoiceId: id,
        paymentId,
        amountMinor: input.amountMinor,
        reason: input.reason,
        reference: input.reference,
        currency: target.currency,
        createdAt: now,
        businessDate: date,
      }).save({ session });
      await auditTenant(access, row._id, "BILLING_REFUND_RECORDED", session);
      return refund(row);
    });
  } catch (error) {
    if (!duplicate(error)) throw error;
    const prior = await BillingRefund.findOne(filter).lean();
    if (!prior) throw error;
    same(prior.fingerprint, fingerprint);
    return refund(prior);
  }
}

export async function invoices(
  access: TenantOperation,
  after?: string,
  patientId?: string,
) {
  const { hospitalId, membershipId } = access.tenant;
  const rows = await BillingInvoice.find({
    hospitalId,
    ...cursor(after),
    ...(patientId ? { patientId: oid(patientId) } : {}),
  })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean();
  if (rows.length)
    await auditTenant(access, membershipId, "BILLING_INVOICES_VIEWED");
  return page(rows, invoice);
}
export async function detail(
  access: TenantOperation,
  id: Types.ObjectId,
  paymentAfter?: string,
  refundAfter?: string,
) {
  const { hospitalId } = access.tenant;
  const scope = { hospitalId, invoiceId: id };
  const row = await BillingInvoice.findOne({ hospitalId, _id: id }).lean();
  if (!row) throw missing();
  const [payments, refunds] = await Promise.all([
    BillingPayment.find({ ...scope, ...cursor(paymentAfter) })
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean(),
    BillingRefund.find({ ...scope, ...cursor(refundAfter) })
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean(),
  ]);
  await auditTenant(access, id, "BILLING_INVOICE_VIEWED");
  const p = page(payments, payment),
    r = page(refunds, refund);
  return {
    invoice: invoice(row),
    payments: p.items,
    refunds: r.items,
    paymentNext: p.nextCursor,
    refundNext: r.nextCursor,
  };
}
export async function receipt(
  access: TenantOperation,
  invoiceId: Types.ObjectId,
  paymentId: Types.ObjectId,
) {
  const { hospitalId } = access.tenant;
  const row = await BillingInvoice.findOne({
    hospitalId,
    _id: invoiceId,
  }).lean();
  const captured =
    row &&
    (await BillingPayment.findOne({
      hospitalId,
      invoiceId,
      _id: paymentId,
    }).lean());
  if (!row || !captured) throw missing();
  await auditTenant(access, paymentId, "BILLING_RECEIPT_VIEWED");
  return {
    invoice: invoice(row),
    payment: payment(captured),
    hospitalName: access.tenant.name,
  };
}
export async function revenue(access: TenantOperation, selected?: string) {
  const { hospitalId, membershipId } = access.tenant;
  const date = selected ?? (await localStockSettings(hospitalId)).date;
  const rows = await BillingPayment.aggregate<{
    _id: string;
    paymentsMinor: number;
    refundsMinor: number;
  }>([
    { $match: { hospitalId, businessDate: date } },
    {
      $project: {
        currency: 1,
        paymentsMinor: "$amountMinor",
        refundsMinor: { $literal: 0 },
      },
    },
    {
      $unionWith: {
        coll: BillingRefund.collection.name,
        pipeline: [
          { $match: { hospitalId, businessDate: date } },
          {
            $project: {
              currency: 1,
              paymentsMinor: { $literal: 0 },
              refundsMinor: "$amountMinor",
            },
          },
        ],
      },
    },
    {
      $group: {
        _id: "$currency",
        paymentsMinor: { $sum: "$paymentsMinor" },
        refundsMinor: { $sum: "$refundsMinor" },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  await auditTenant(access, membershipId, "BILLING_DAILY_REVENUE_VIEWED");
  return {
    date,
    items: rows.map(({ _id, paymentsMinor, refundsMinor }) => ({
      currency: _id,
      paymentsMinor,
      refundsMinor,
      netMinor: paymentsMinor - refundsMinor,
    })),
  };
}

export async function patientLookup(access: TenantOperation, number: string) {
  const patient = await Patient.findOne({
    hospitalId: access.tenant.hospitalId,
    patientNumber: number,
  })
    .select("fullName patientNumber")
    .lean();
  if (!patient) throw missing();
  await auditTenant(access, patient._id, "BILLING_PATIENT_LOOKUP");
  return {
    id: String(patient._id),
    name: patient.fullName,
    number: patient.patientNumber,
  };
}
export async function sources(
  access: TenantOperation,
  patientId: Types.ObjectId,
  kind: Line["kind"],
  after?: string,
) {
  const { hospitalId } = access.tenant;
  const available: PipelineStage[] = [
    {
      $lookup: {
        from: BillingCharge.collection.name,
        localField: "_id",
        foreignField: "sourceId",
        pipeline: [{ $match: { hospitalId, kind } }, { $project: { _id: 1 } }],
        as: "charged",
      },
    },
    { $match: { "charged.0": { $exists: false } } },
    { $sort: { _id: -1 } },
    { $limit: limit + 1 },
  ];
  type Source = {
    _id: Types.ObjectId;
    description: string;
    at: Date;
    amountMinor?: number;
    currency?: string;
  };
  const filter = { hospitalId, ...cursor(after) };
  let rows: Source[];
  if (kind === "CONSULTATION") {
    rows = await AppointmentRecord.aggregate<Source>([
      { $match: { ...filter, patientId, status: "COMPLETED" } },
      ...available,
      {
        $project: {
          description: { $literal: "Consultation" },
          at: "$startsAt",
        },
      },
    ]);
  } else if (kind === "LAB") {
    rows = await LabOrder.aggregate<Source>([
      { $match: { ...filter, patientId, stage: "FINALIZED" } },
      ...available,
      { $project: { description: "$test.name", at: "$finalizedAt" } },
    ]);
  } else {
    rows = await StockMovement.aggregate<Source>([
      { $match: { ...filter, kind: "DISPENSE" } },
      {
        $lookup: {
          from: ClinicalEntry.collection.name,
          localField: "prescriptionId",
          foreignField: "_id",
          pipeline: [
            { $match: { hospitalId, kind: "PRESCRIPTION" } },
            { $project: { encounterId: 1 } },
          ],
          as: "prescription",
        },
      },
      { $unwind: "$prescription" },
      {
        $lookup: {
          from: Encounter.collection.name,
          localField: "prescription.encounterId",
          foreignField: "_id",
          pipeline: [
            { $match: { hospitalId, patientId } },
            { $project: { _id: 1 } },
          ],
          as: "encounter",
        },
      },
      { $match: { "encounter.0": { $exists: true } } },
      ...available,
      {
        $project: {
          description: "$medicineName",
          at: "$createdAt",
          amountMinor: { $multiply: ["$quantity", "$unitPriceMinor"] },
          currency: 1,
        },
      },
    ]);
  }
  if (rows.length)
    await auditTenant(access, patientId, "BILLING_CHARGE_SOURCES_VIEWED");
  return page(rows, (row) => ({
    id: String(row._id),
    description: row.description,
    at: row.at.toISOString(),
    amountMinor: row.amountMinor,
    currency: row.currency,
  }));
}
