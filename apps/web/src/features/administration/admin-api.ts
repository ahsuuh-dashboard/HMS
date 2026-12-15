import {
  adminDepartment,
  adminDepartments,
  adminHospital,
  adminHospitals,
  adminRole,
  adminRoles,
  adminStaff,
  adminStaffPage,
  adminHospitalSettings,
  staffInviteResponse,
  membershipPreferences,
} from "@medaxis/validation";
import { apiRequest } from "@/lib/api";

export type Access = {
  csrfToken: string;
  permissions: string[];
  accountId: string;
  membershipId?: string;
  hospitalId?: string;
};
export const key = (access: Access) =>
  [
    "administration",
    access.accountId,
    access.hospitalId ?? "platform",
    access.membershipId ?? "platform",
  ] as const;
type Schema<T> = { parse(input: unknown): T };
const ignored = { parse: () => undefined };
function headers(access: Access) {
  return access.membershipId
    ? { "X-MedAxis-Membership": access.membershipId }
    : {};
}
function read<T>(
  access: Access,
  path: `/${string}`,
  schema: Schema<T>,
  signal: AbortSignal,
  query: Record<string, string> = {},
) {
  const params = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value),
  );
  return apiRequest(`${path}${params.size ? "?" + params : ""}`, schema, {
    signal,
    headers: headers(access),
  });
}
function write<T>(
  access: Access,
  path: `/${string}`,
  schema: Schema<T>,
  method: string,
  body: object = {},
  idempotencyKey?: string,
) {
  return apiRequest(path, schema, {
    method,
    body: JSON.stringify(body),
    headers: {
      ...headers(access),
      "Content-Type": "application/json",
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
  });
}

const base = "/platform/hospitals";
export const hospitals = (
  access: Access,
  after: string,
  status: string,
  signal: AbortSignal,
) => read(access, base, adminHospitals, signal, { after, status });
export const hospital = (access: Access, id: string, signal: AbortSignal) =>
  read(access, `${base}/${id}`, adminHospital, signal);
export const onboard = (access: Access, data: object, idempotencyKey: string) =>
  write(access, base, adminHospital, "POST", data, idempotencyKey);
export const changeHospital = (
  access: Access,
  id: string,
  method: "PATCH" | "PUT" | "POST",
  action: "" | "/status" | "/settings" | "/subscription",
  data: object,
) => write(access, `${base}/${id}${action}`, adminHospital, method, data);
export const hospitalInvitation = (access: Access, id: string) =>
  write(access, `${base}/${id}/invitation`, ignored, "POST");
export const departments = (
  access: Access,
  after: string,
  signal: AbortSignal,
) => read(access, "/tenant/departments", adminDepartments, signal, { after });
export const department = (access: Access, name: string, id?: string) =>
  write(
    access,
    `/tenant/departments${id ? "/" + id : ""}`,
    adminDepartment,
    id ? "PATCH" : "POST",
    { name },
  );
export const roles = (access: Access, after: string, signal: AbortSignal) =>
  read(access, "/tenant/roles", adminRoles, signal, { after });
export const role = (access: Access, data: object, id?: string) =>
  write(
    access,
    `/tenant/roles${id ? "/" + id + "/permissions" : ""}`,
    adminRole,
    id ? "PUT" : "POST",
    data,
  );
export const staff = (access: Access, after: string, signal: AbortSignal) =>
  read(access, "/tenant/staff", adminStaffPage, signal, { after });
export const invite = (access: Access, data: object) =>
  write(access, "/tenant/staff/invitations", staffInviteResponse, "POST", data);
export const staffChange = (access: Access, id: string, data: object) =>
  write(access, `/tenant/staff/${id}`, adminStaff, "PATCH", data);
export const staffInvitation = (access: Access, id: string) =>
  write(access, `/tenant/staff/${id}/invitation`, ignored, "POST");
export const settings = (access: Access, signal: AbortSignal) =>
  read(access, "/tenant/settings", adminHospitalSettings, signal);
export const saveSettings = (access: Access, data: object) =>
  write(access, "/tenant/settings", adminHospitalSettings, "PUT", data);
export const preferences = (access: Access, signal: AbortSignal) =>
  read(
    access,
    `/tenant/memberships/${access.membershipId}/preferences`,
    membershipPreferences,
    signal,
  );
export const savePreferences = (access: Access, preferredName: string) =>
  write(
    access,
    `/tenant/memberships/${access.membershipId}/preferences`,
    membershipPreferences,
    "PATCH",
    { preferredName },
  );
