import {
  clinicalAttachmentSchema,
  clinicalQueueSchema,
  clinicalVisitDetailSchema,
  clinicalVisitPageSchema,
  clinicalVisitSchema,
  prescriptionPrintSchema,
  type ClinicalAttachmentType,
} from "@medaxis/validation";
import type { PatientAccess } from "@/features/patients/patient-api";
import { apiRequest } from "@/lib/api";
type Parse<T> = { parse(input: unknown): T };
export type ClinicalAccess = PatientAccess;
const base = "/tenant/clinical";
const ignored = { parse: () => undefined };
export const clinicalKey = (access: ClinicalAccess) =>
  ["clinical", access.tenant.hospitalId, access.tenant.membershipId] as const;
function get<T>(
  access: ClinicalAccess,
  path: string,
  schema: Parse<T>,
  signal: AbortSignal,
) {
  return apiRequest(`${base}${path}`, schema, {
    signal,
    headers: { "X-MedAxis-Membership": access.tenant.membershipId },
  });
}
function submit<T>(
  access: ClinicalAccess,
  path: string,
  schema: Parse<T>,
  data: object,
) {
  return apiRequest(`${base}${path}`, schema, {
    method: "POST",
    body: JSON.stringify(data),
    headers: {
      "Content-Type": "application/json",
      "X-MedAxis-Request": "1",
      "X-CSRF-Token": access.csrfToken,
      "X-MedAxis-Membership": access.tenant.membershipId,
    },
  });
}
const qs = (data: Record<string, string>) => {
  const entries = Object.entries(data).filter(([, value]) => value);
  return entries.length ? "?" + new URLSearchParams(entries) : "";
};
export const visits = (
  access: ClinicalAccess,
  after: string,
  patientId: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "/visits" + qs({ after, patientId }),
    clinicalVisitPageSchema,
    signal,
  );
export const queue = (
  access: ClinicalAccess,
  after: string,
  signal: AbortSignal,
) => get(access, "/queue" + qs({ after }), clinicalQueueSchema, signal);
export const openVisit = (access: ClinicalAccess, appointmentId: string) =>
  submit(access, "/visits", clinicalVisitSchema, { appointmentId });
export const details = (
  access: ClinicalAccess,
  id: string,
  entriesAfter: string,
  filesAfter: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "/visits/" + id + qs({ entriesAfter, filesAfter }),
    clinicalVisitDetailSchema,
    signal,
  );
export const saveEntry = (
  access: ClinicalAccess,
  id: string,
  kind: "notes" | "prescriptions",
  data: object,
  amendment: boolean,
) =>
  submit(
    access,
    "/visits/" + id + "/" + kind + (amendment ? "/amendments" : ""),
    ignored,
    data,
  );
export const signEntry = (
  access: ClinicalAccess,
  id: string,
  entryId: string,
) =>
  submit(
    access,
    "/visits/" + id + "/entries/" + entryId + "/sign",
    ignored,
    {},
  );
export const loadPrint = (
  access: ClinicalAccess,
  id: string,
  entryId: string,
  signal: AbortSignal,
) =>
  get(
    access,
    "/visits/" + id + "/prescriptions/" + entryId + "/print",
    prescriptionPrintSchema,
    signal,
  );
export function upload(
  access: ClinicalAccess,
  id: string,
  file: File,
  mediaType: ClinicalAttachmentType,
) {
  return apiRequest(
    `${base}/visits/${id}/attachments`,
    clinicalAttachmentSchema,
    {
      method: "POST",
      body: file,
      headers: {
        "Content-Type": "application/octet-stream",
        "X-MedAxis-Request": "1",
        "X-CSRF-Token": access.csrfToken,
        "X-MedAxis-Membership": access.tenant.membershipId,
        "X-Clinical-Filename": encodeURIComponent(file.name),
        "X-Clinical-Media-Type": mediaType,
      },
    },
  );
}
export async function download(
  access: ClinicalAccess,
  id: string,
  fileId: string,
  name: string,
) {
  const response = await fetch(
    "/api/v1" + base + "/visits/" + id + "/attachments/" + fileId,
    {
      credentials: "same-origin",
      headers: { "X-MedAxis-Membership": access.tenant.membershipId },
    },
  );
  if (!response.ok) throw new Error("The attachment could not be downloaded.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
