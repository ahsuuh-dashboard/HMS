import {
  patientHistorySchema,
  patientPageSchema,
  patientProfileSchema,
  patientSummarySchema,
  type AuthenticatedSessionResponse,
  type PatientInput,
  type PatientProfile,
} from "@medaxis/validation";
import { apiRequest } from "@/lib/api";
export type PatientAccess = {
  tenant: NonNullable<AuthenticatedSessionResponse["tenant"]>;
  csrfToken: string;
  permissions: string[];
};
const base = "/tenant/patients";
function options(access: PatientAccess, signal?: AbortSignal) {
  return {
    headers: { "X-MedAxis-Membership": access.tenant.membershipId },
    ...(signal ? { signal } : {}),
  };
}
function mutation(
  access: PatientAccess,
  method: string,
  body: object,
  key?: string,
) {
  return {
    method,
    body: JSON.stringify(body),
    headers: {
      ...options(access).headers,
      "Content-Type": "application/json",
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
  };
}
export const patientKey = (access: PatientAccess) =>
  ["patients", access.tenant.hospitalId, access.tenant.membershipId] as const;
export function fetchPatients(
  access: PatientAccess,
  filters: { q: string; status: string; after: string },
  signal: AbortSignal,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value) params.set(key, value);
  return apiRequest(
    `${base}?${params}`,
    patientPageSchema,
    options(access, signal),
  );
}
export function fetchPatient(
  access: PatientAccess,
  id: string,
  signal: AbortSignal,
) {
  return apiRequest(
    `${base}/${id}`,
    patientProfileSchema,
    options(access, signal),
  );
}
export function fetchHistory(
  access: PatientAccess,
  id: string,
  after: string,
  signal: AbortSignal,
) {
  return apiRequest(
    `${base}/${id}/history${after ? "?after=" + encodeURIComponent(after) : ""}`,
    patientHistorySchema,
    options(access, signal),
  );
}
export function createPatient(
  access: PatientAccess,
  input: PatientInput,
  key: string,
) {
  return apiRequest(
    `${base}`,
    patientSummarySchema,
    mutation(access, "POST", input, key),
  );
}
export function editPatient(
  access: PatientAccess,
  patient: PatientProfile,
  input: PatientInput,
) {
  return apiRequest(
    `${base}/${patient.id}`,
    patientSummarySchema,
    mutation(access, "PATCH", { ...input, version: patient.version }),
  );
}
export function toggleStatus(access: PatientAccess, patient: PatientProfile) {
  return apiRequest(
    `${base}/${patient.id}/status`,
    patientSummarySchema,
    mutation(access, "POST", {
      status: patient.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
      version: patient.version,
    }),
  );
}
