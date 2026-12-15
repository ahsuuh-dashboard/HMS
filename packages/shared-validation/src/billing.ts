import { z } from "zod";
import { objectIdSchema as id } from "./auth.js";
export const billingPermissions = [
  "billing.view",
  "billing.manage",
  "billing.refund",
] as const;
export const chargeKind = z.enum(["CONSULTATION", "LAB", "MEDICINE"]);
export const paymentMethod = z.enum(["CASH", "CARD", "BANK_TRANSFER", "OTHER"]);
const money = z.number().int().min(0).max(1_000_000_000_000);
const positive = money.min(1);
const charge = z.strictObject({
  kind: chargeKind,
  sourceId: id,
  amountMinor: money.optional(),
});
export const invoiceInput = z.strictObject({
  key: id,
  patientId: id,
  lines: z.array(charge).min(1).max(20),
  discountMinor: money,
});
export const paymentInput = z.strictObject({
  key: id,
  method: paymentMethod,
  amountMinor: positive,
  reference: z.string().trim().max(100),
});
export const refundInput = z.strictObject({
  key: id,
  paymentId: id,
  amountMinor: positive,
  reason: z.string().trim().min(1).max(300),
  reference: z.string().trim().max(100),
});
export const invoiceEntry = z.object({
  id,
  patientId: id,
  patientName: z.string(),
  patientNumber: z.string(),
  currency: z.string(),
  createdAt: z.iso.datetime(),
  subtotalMinor: money,
  discountMinor: money,
  totalMinor: money,
  paidMinor: money,
  balanceMinor: money,
  lines: z.array(
    charge.extend({ description: z.string(), amountMinor: money }),
  ),
});
export const paymentEntry = z.object({
  id,
  invoiceId: id,
  method: paymentMethod,
  amountMinor: positive,
  refundedMinor: money,
  reference: z.string(),
  createdAt: z.iso.datetime(),
});
export const refundEntry = z.object({
  id,
  invoiceId: id,
  paymentId: id,
  amountMinor: positive,
  reason: z.string(),
  reference: z.string(),
  createdAt: z.iso.datetime(),
});
export const invoicePage = z.object({
  items: z.array(invoiceEntry),
  nextCursor: id.nullable(),
});
export const invoiceDetail = z.object({
  invoice: invoiceEntry,
  payments: z.array(paymentEntry),
  refunds: z.array(refundEntry),
  paymentNext: id.nullable(),
  refundNext: id.nullable(),
});
export const revenueSchema = z.object({
  date: z.iso.date(),
  items: z.array(
    z.object({
      currency: z.string(),
      paymentsMinor: z.number().int(),
      refundsMinor: z.number().int(),
      netMinor: z.number().int(),
    }),
  ),
});
export type Invoice = z.infer<typeof invoiceEntry>;

export const receiptSchema = z.object({
  invoice: invoiceEntry,
  payment: paymentEntry,
  hospitalName: z.string(),
});
export const billingPatient = z.object({
  id,
  name: z.string(),
  number: z.string(),
});
export const sourcePage = z.object({
  items: z.array(
    z.object({
      id,
      description: z.string(),
      at: z.iso.datetime(),
      amountMinor: money.optional(),
      currency: z.string().optional(),
    }),
  ),
  nextCursor: id.nullable(),
});
