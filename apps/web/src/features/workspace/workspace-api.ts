import {
  careQueue,
  nursePage,
  vitalEntry,
  vitalsPage,
  workspaceMetrics,
} from "@medaxis/validation";
import type { PatientAccess } from "@/features/patients/patient-api";
import { apiRequest } from "@/lib/api";

const base = "/tenant/care";
export const careKey = (access: PatientAccess) =>
  ["care", access.tenant.hospitalId, access.tenant.membershipId] as const;
const membership = (access: PatientAccess) => ({
  "X-MedAxis-Membership": access.tenant.membershipId,
});
function get<T>(
  access: PatientAccess,
  path: string,
  schema: { parse(data: unknown): T },
  after: string,
  signal: AbortSignal,
) {
  return apiRequest(
    `${base}${path}${after ? "?after=" + encodeURIComponent(after) : ""}`,
    schema,
    { signal, headers: membership(access) },
  );
}
function write<T>(
  access: PatientAccess,
  path: string,
  schema: { parse(data: unknown): T },
  method: string,
  data: object,
) {
  return apiRequest(`${base}${path}`, schema, {
    method,
    body: JSON.stringify(data),
    headers: {
      ...membership(access),
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
      "Content-Type": "application/json",
    },
  });
}
export const queue = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/queue", careQueue, after, signal);
export const vitals = (
  access: PatientAccess,
  id: string,
  doctor: boolean,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    (doctor ? "/doctor" : "") + "/visits/" + id + "/vitals",
    vitalsPage,
    after,
    signal,
  );
export const nurses = (
  access: PatientAccess,
  id: string,
  assigned: boolean,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "/doctor/visits/" + id + (assigned ? "/assignments" : "/nurses"),
    nursePage,
    after,
    signal,
  );
export const assign = (
  access: PatientAccess,
  id: string,
  membershipId: string,
  active: boolean,
) =>
  write(
    access,
    "/doctor/visits/" + id + "/assignments",
    { parse: () => undefined },
    "PUT",
    { membershipId, active },
  );
export const record = (access: PatientAccess, id: string, data: object) =>
  write(access, "/visits/" + id + "/vitals", vitalEntry, "POST", data);
export const platformOverview = (signal: AbortSignal) =>
  apiRequest("/platform/overview", workspaceMetrics, { signal });
export const hospitalOverview = (access: PatientAccess, signal: AbortSignal) =>
  apiRequest("/tenant/overview", workspaceMetrics, {
    signal,
    headers: membership(access),
  });
