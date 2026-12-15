import {
  notificationPage,
  reportResult,
  type ReportKind,
} from "@medaxis/validation";
import { ApiError, apiRequest } from "@/lib/api";

export type Access = {
  accountId: string;
  membershipId?: string;
  hospitalId?: string;
  platform: boolean;
  csrfToken: string;
};
export const reportKey = (access: Access) =>
  [
    "reporting",
    access.accountId,
    access.hospitalId ?? "platform",
    access.membershipId ?? "platform",
  ] as const;
const tenantHeaders = (access: Access) =>
  access.membershipId ? { "X-MedAxis-Membership": access.membershipId } : {};
const scope = (access: Access) => (access.platform ? "/platform" : "/tenant");
type Dates = { from: string; to: string };
function datesQuery(dates?: Dates) {
  return dates ? "?" + new URLSearchParams(dates) : "";
}
export function report(
  access: Access,
  kind: ReportKind,
  signal: AbortSignal,
  dates?: Dates,
) {
  return apiRequest(
    access.platform
      ? "/platform/reports"
      : `/tenant/reports/${kind}${datesQuery(dates)}`,
    reportResult,
    { signal, headers: tenantHeaders(access) },
  );
}
export async function download(
  access: Access,
  kind: ReportKind,
  dates?: Dates,
) {
  const response = await fetch(
    `/api/v1/tenant/reports/${kind}/export.csv${datesQuery(dates)}`,
    { credentials: "same-origin", headers: tenantHeaders(access) },
  );
  if (!response.ok)
    throw new ApiError(
      response.status,
      "EXPORT_FAILED",
      "The report could not be downloaded.",
    );
  if (!response.headers.get("Content-Type")?.startsWith("text/csv"))
    throw new Error("The report export returned an unexpected file type.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "medaxis-" + kind + ".csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function notifications(
  access: Access,
  after: string,
  signal: AbortSignal,
) {
  return apiRequest(
    `${scope(access)}/notifications${after ? "?after=" + encodeURIComponent(after) : ""}`,
    notificationPage,
    { signal, headers: tenantHeaders(access) },
  );
}
export function markRead(access: Access, id: string) {
  return apiRequest(
    `${scope(access)}/notifications/${id}/read`,
    { parse: () => undefined },
    {
      method: "PATCH",
      body: "{}",
      headers: {
        ...tenantHeaders(access),
        "Content-Type": "application/json",
        "X-MedAxis-Request": "1",
        "X-CSRF-Token": access.csrfToken,
      },
    },
  );
}
