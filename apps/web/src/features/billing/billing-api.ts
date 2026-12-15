import {
  billingPatient,
  invoiceDetail,
  invoiceEntry,
  invoicePage,
  paymentEntry,
  receiptSchema,
  refundEntry,
  revenueSchema,
  sourcePage,
} from "@medaxis/validation";
import type { PatientAccess } from "@/features/patients/patient-api";
import { apiRequest } from "@/lib/api";
const root = "/tenant/billing";
export const key = (access: PatientAccess) =>
  ["billing", access.tenant.hospitalId, access.tenant.membershipId] as const;
function get<T>(
  access: PatientAccess,
  path: string,
  schema: { parse(value: unknown): T },
  signal: AbortSignal,
  query: Record<string, string> = {},
) {
  const qs = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value),
  );
  return apiRequest(`${root}${path}${qs.size ? "?" + qs : ""}`, schema, {
    signal,
    headers: { "X-MedAxis-Membership": access.tenant.membershipId },
  });
}
function post<T>(
  access: PatientAccess,
  path: string,
  schema: { parse(value: unknown): T },
  body: object,
) {
  return apiRequest(`${root}${path}`, schema, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      "X-MedAxis-Membership": access.tenant.membershipId,
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
    },
  });
}
export const invoices = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/invoices", invoicePage, signal, { after });
export const patient = (
  access: PatientAccess,
  number: string,
  signal: AbortSignal,
) => get(access, "/patient", billingPatient, signal, { number });
export const sources = (
  access: PatientAccess,
  id: string,
  kind: string,
  after: string,
  signal: AbortSignal,
) =>
  get(access, "/patients/" + id + "/sources", sourcePage, signal, {
    kind,
    after,
  });
export const create = (access: PatientAccess, input: object) =>
  post(access, "/invoices", invoiceEntry, input);
export const detail = (
  access: PatientAccess,
  id: string,
  paymentAfter: string,
  refundAfter: string,
  signal: AbortSignal,
) =>
  get(access, "/invoices/" + id, invoiceDetail, signal, {
    paymentAfter,
    refundAfter,
  });
export const pay = (access: PatientAccess, id: string, input: object) =>
  post(access, "/invoices/" + id + "/payments", paymentEntry, input);
export const refund = (access: PatientAccess, id: string, input: object) =>
  post(access, "/invoices/" + id + "/refunds", refundEntry, input);
export const receipt = (
  access: PatientAccess,
  id: string,
  payment: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "/invoices/" + id + "/payments/" + payment + "/receipt",
    receiptSchema,
    signal,
  );
export const revenue = (
  access: PatientAccess,
  date: string,
  signal: AbortSignal,
) => get(access, "/revenue", revenueSchema, signal, { date });
