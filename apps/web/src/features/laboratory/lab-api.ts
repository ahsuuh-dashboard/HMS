import {
  labCatalog,
  labEncounters,
  labQueue,
  labRecord,
  labTechnicians,
  testDefinition,
  type LabPermission,
  type LabStage,
} from "@medaxis/validation";
import type { PatientAccess } from "@/features/patients/patient-api";
import { apiRequest } from "@/lib/api";

const base = "/tenant/laboratory";
export const labKey = (access: PatientAccess) =>
  ["laboratory", access.tenant.hospitalId, access.tenant.membershipId] as const;
const headers = (access: PatientAccess, view: LabPermission) => ({
  "X-MedAxis-Membership": access.tenant.membershipId,
  "X-MedAxis-Lab-View": view,
});
function path(resource: string, query: Record<string, string>): `/${string}` {
  const params = new URLSearchParams(
    Object.entries(query).filter(([, value]) => value),
  );
  return `${base}${resource}${params.size ? "?" + params : ""}`;
}
function get<T>(
  access: PatientAccess,
  view: LabPermission,
  resource: string,
  schema: { parse(input: unknown): T },
  query: Record<string, string>,
  signal: AbortSignal,
) {
  return apiRequest(path(resource, query), schema, {
    signal,
    headers: headers(access, view),
  });
}
function send<T>(
  access: PatientAccess,
  resource: string,
  schema: { parse(input: unknown): T },
  data: object,
  method = "POST",
) {
  return apiRequest(`${base}${resource}`, schema, {
    method,
    body: JSON.stringify(data),
    headers: {
      "Content-Type": "application/json",
      "X-MedAxis-Membership": access.tenant.membershipId,
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
    },
  });
}
export const orders = (
  access: PatientAccess,
  view: LabPermission,
  after: string,
  stage: LabStage | "",
  patientId: string,
  signal: AbortSignal,
) =>
  get(access, view, "/orders", labQueue, { after, stage, patientId }, signal);
export const catalog = (
  access: PatientAccess,
  view: "lab.order" | "lab.catalog",
  after: string,
  signal: AbortSignal,
) => get(access, view, "/catalog", labCatalog, { after }, signal);
export const encounters = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "lab.order", "/encounters", labEncounters, { after }, signal);
export const technicians = (
  access: PatientAccess,
  after: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "lab.coordinate",
    "/technicians",
    labTechnicians,
    { after },
    signal,
  );
export const createTest = (access: PatientAccess, data: object) =>
  send(access, "/catalog", testDefinition, data);
export const setTest = (access: PatientAccess, id: string, active: boolean) =>
  send(access, "/catalog/" + id, testDefinition, { active }, "PATCH");
export const requestTest = (access: PatientAccess, data: object) =>
  send(access, "/orders", labRecord, data);
export const changeOrder = (
  access: PatientAccess,
  id: string,
  action: string,
  data: object,
) => send(access, "/orders/" + id + "/" + action, labRecord, data);

export async function downloadReport(
  access: PatientAccess,
  view: LabPermission,
  id: string,
) {
  const response = await fetch(
    "/api/v1" + base + "/orders/" + id + "/report.pdf",
    {
      credentials: "same-origin",
      headers: headers(access, view),
    },
  );
  if (response.status === 422)
    throw new Error(
      "The PDF font cannot display all report characters. The complete result is shown in Laboratory.",
    );
  if (
    !response.ok ||
    !response.headers.get("Content-Type")?.startsWith("application/pdf")
  )
    throw new Error("The finalized report could not be downloaded.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "laboratory-" + id + ".pdf";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
