import {
  lowStockPage,
  medicinePage,
  medicineSchema,
  movementPage,
  movementSchema,
  pharmacyPrescription,
  prescribingCatalog,
  stockBatchPage,
  supplierPage,
  supplierSchema,
} from "@medaxis/validation";
import type { PatientAccess } from "@/features/patients/patient-api";
import { apiRequest } from "@/lib/api";
const base = "/tenant/pharmacy";
const tenant = (access: PatientAccess) => ({
  "X-MedAxis-Membership": access.tenant.membershipId,
});
export const pharmacyKey = (access: PatientAccess) =>
  ["pharmacy", access.tenant.hospitalId, access.tenant.membershipId] as const;
function get<T>(
  access: PatientAccess,
  resource: string,
  schema: { parse(input: unknown): T },
  signal: AbortSignal,
  query: Record<string, string> = {},
  headers: Record<string, string> = {},
) {
  const params = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value),
  );
  return apiRequest(
    `${base}${resource}${params.size ? "?" + params : ""}`,
    schema,
    { signal, headers: { ...tenant(access), ...headers } },
  );
}
function write<T>(
  access: PatientAccess,
  resource: string,
  schema: { parse(input: unknown): T },
  input: object,
  method = "POST",
) {
  return apiRequest(`${base}${resource}`, schema, {
    method,
    body: JSON.stringify(input),
    headers: {
      ...tenant(access),
      "Content-Type": "application/json",
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
    },
  });
}

export const medicines = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/medicines", medicinePage, signal, { after });
export const suppliers = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/suppliers", supplierPage, signal, { after });
export const batches = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
  filters: { expired?: boolean; medicineId?: string } = {},
) =>
  get(access, "/batches", stockBatchPage, signal, {
    after,
    expired: filters.expired ? "true" : "",
    medicineId: filters.medicineId ?? "",
  });
export const moves = (
  access: PatientAccess,
  after: string,
  kind: string,
  signal: AbortSignal,
) => get(access, "/movements", movementPage, signal, { after, kind });
export const lowStock = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/alerts/low-stock", lowStockPage, signal, { after });
export const prescription = (
  access: PatientAccess,
  id: string,
  signal: AbortSignal,
) => get(access, "/prescriptions/" + id, pharmacyPrescription, signal);
export const prescribingProducts = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
  amendment: boolean,
) =>
  get(
    access,
    "/prescribing-catalog",
    prescribingCatalog,
    signal,
    { after },
    {
      "X-MedAxis-Prescribing-Action": amendment
        ? "medical_records.amend"
        : "medical_records.create",
    },
  );
export const saveMedicine = (
  access: PatientAccess,
  input: object,
  id?: string,
) =>
  write(
    access,
    "/medicines" + (id ? "/" + id : ""),
    medicineSchema,
    input,
    id ? "PATCH" : "POST",
  );
export const saveSupplier = (
  access: PatientAccess,
  input: object,
  id?: string,
) =>
  write(
    access,
    "/suppliers" + (id ? "/" + id : ""),
    supplierSchema,
    input,
    id ? "PATCH" : "POST",
  );
export const post = (
  access: PatientAccess,
  resource: "purchases" | "sales" | "dispenses" | "returns" | "adjustments",
  input: object,
) => write(access, "/" + resource, movementSchema, input);
