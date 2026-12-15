import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import {
  reportKinds,
  reportPeriod,
  type ReportKind,
} from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass } from "@/components/ui/fields";
import {
  Field,
  Pager,
  QueryState,
  Section,
  message,
} from "@/features/pharmacy/shared";
import { useCursor, utcDate } from "@/features/scheduling/shared";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import { ApiError } from "@/lib/api";
import * as api from "./reporting-api";

const labels: Record<ReportKind, string> = {
  registrations: "Daily registrations",
  appointments: "Appointments by doctor",
  revenue: "Revenue",
  laboratory: "Laboratory workload",
  stock: "Medicine stock",
  performance: "Hospital performance",
};
const notifications = {
  APPOINTMENT_REMINDER: "Appointment reminder",
  LAB_FINALIZED: "Laboratory report ready",
  LOW_STOCK: "Low stock",
  SUBSCRIPTION_EXPIRY: "Subscription expiry",
  HOSPITAL_SUSPENDED: "Hospital suspension",
  ADMINISTRATIVE: "Administration",
};

function Reports({
  access,
  canExport,
}: {
  access: api.Access;
  canExport: boolean;
}) {
  const [kind, setKind] = useState<ReportKind>("registrations");
  const [dates, setDates] = useState<{ from: string; to: string }>();
  const [invalid, setInvalid] = useState("");
  const range = kind === "stock" ? undefined : dates;
  const query = useQuery({
    queryKey: [...api.reportKey(access), "report", kind, range],
    queryFn: ({ signal }) => api.report(access, kind, signal, range),
    gcTime: 0,
    retry: false,
  });
  const exportJob = useMutation({
    mutationFn: () => api.download(access, kind, range),
  });
  return (
    <Section
      title={access.platform ? "Platform statistics" : "Hospital reports"}
    >
      {!access.platform && (
        <>
          <div className="max-w-xs">
            <Field label="Report type">
              <select
                className={fieldClass}
                value={kind}
                onChange={(event) => {
                  setKind(reportKinds.parse(event.target.value));
                  setInvalid("");
                  exportJob.reset();
                }}
              >
                {reportKinds.options.map((value) => (
                  <option key={value} value={value}>
                    {labels[value]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {kind !== "stock" && (
            <form
              key={kind + (query.data?.from ?? "") + (query.data?.to ?? "")}
              className="grid gap-3 sm:grid-cols-3 sm:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const valid = reportPeriod.safeParse({
                  from: form.get("from"),
                  to: form.get("to"),
                });
                if (!valid.success) {
                  setInvalid("Enter a business date range of 1–31 days.");
                  return;
                }
                setInvalid("");
                setDates(valid.data);
                exportJob.reset();
              }}
            >
              <Field label="From business date">
                <input
                  className={fieldClass}
                  type="date"
                  name="from"
                  required
                  defaultValue={range?.from ?? query.data?.from}
                />
              </Field>
              <Field label="To business date">
                <input
                  className={fieldClass}
                  type="date"
                  name="to"
                  required
                  defaultValue={range?.to ?? query.data?.to}
                />
              </Field>
              <PrimaryButton className="w-fit" type="submit">
                Apply dates
              </PrimaryButton>
            </form>
          )}
          {invalid && (
            <p role="alert" className="text-sm text-destructive">
              {invalid}
            </p>
          )}
          {canExport && (
            <SecondaryButton
              className="w-fit"
              loading={exportJob.isPending}
              disabled={!query.isSuccess}
              onClick={() => exportJob.mutate()}
            >
              Download CSV
            </SecondaryButton>
          )}
          {exportJob.error && (
            <p role="alert" className="text-sm text-destructive">
              {message(exportJob.error)}
            </p>
          )}
          {exportJob.isSuccess && (
            <p role="status" className="text-sm">
              CSV download started.
            </p>
          )}
        </>
      )}
      <QueryState
        pending={query.isPending}
        error={query.error}
        empty={query.data?.rows.length === 0}
        retry={() => void query.refetch()}
      />
      {query.data && (
        <div className="grid min-w-0 gap-2">
          <div>
            <h3 className="font-semibold">{query.data.title}</h3>
            <p className="text-sm text-muted-foreground">
              {query.data.from}
              {query.data.to !== query.data.from &&
                " to " + query.data.to} · {query.data.timeZone}
            </p>
          </div>
          {!!query.data.rows.length && (
            <div
              className="overflow-x-auto rounded-md border border-border"
              tabIndex={0}
              aria-label="Report table"
            >
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-muted">
                  <tr>
                    {query.data.columns.map((heading) => (
                      <th
                        scope="col"
                        key={heading}
                        className="border-b border-border px-3 py-2 font-medium"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {query.data.rows.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, column) => (
                        <td className="px-3 py-2 align-top" key={column}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function Inbox({ access }: { access: api.Access }) {
  const cursor = useCursor();
  const client = useQueryClient();
  const key = [...api.reportKey(access), "inbox"] as const;
  const query = useQuery({
    queryKey: [...key, cursor.after],
    queryFn: ({ signal }) => api.notifications(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
    refetchInterval: 60_000,
  });
  const mark = useMutation({
    mutationFn: (id: string) => api.markRead(access, id),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  return (
    <Section title="Inbox">
      <QueryState
        pending={query.isPending}
        error={query.error}
        empty={query.data?.items.length === 0}
        retry={() => void query.refetch()}
      />
      {mark.error && (
        <p role="alert" className="text-sm text-destructive">
          {message(mark.error)}
        </p>
      )}
      <ul className="divide-y divide-border">
        {query.data?.items.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-start justify-between gap-3 py-3"
          >
            <div className="min-w-0 break-words">
              <h3 className="font-medium">{notifications[row.kind]}</h3>
              <p className="text-sm">{row.message}</p>
              <p className="text-sm text-muted-foreground">
                {row.hospitalName} · {utcDate(row.createdAt)} ·{" "}
                {row.readAt ? "Read" : "Unread"}
              </p>
            </div>
            {!row.readAt && (
              <SecondaryButton
                disabled={mark.isPending}
                onClick={() => mark.mutate(row.id)}
              >
                Mark as read
              </SecondaryButton>
            )}
          </li>
        ))}
      </ul>
      <Pager cursor={cursor} next={query.data?.nextCursor} />
    </Section>
  );
}

export default function Reporting() {
  const location = useLocation();
  const inbox = location.pathname === "/notifications";
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
    refetchOnMount: "always",
  });
  if (query.error instanceof ApiError && query.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  if (!query.data || query.isError)
    return (
      <main className="mx-auto max-w-3xl p-6">
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </main>
    );
  const account = query.data;
  const platform = account.account.accountType === "PLATFORM_ADMIN";
  const permission = platform ? "platform.reports.view" : "reports.view";
  const allowed = platform
    ? account.permissions.includes(permission)
    : !!account.tenant && (inbox || account.permissions.includes(permission));
  const access = {
    accountId: account.account.id,
    csrfToken: account.csrfToken,
    platform,
    ...(account.tenant
      ? {
          hospitalId: account.tenant.hospitalId,
          membershipId: account.tenant.membershipId,
        }
      : {}),
  };
  return (
    <main className="mx-auto grid min-w-0 max-w-6xl gap-6 px-4 py-6 sm:px-8">
      <div className="flex flex-wrap gap-2">
        <LinkButton secondary to="/auth/account">
          Back to account
        </LinkButton>
        {allowed && !inbox && (
          <LinkButton secondary to="/notifications">
            Notifications
          </LinkButton>
        )}
        {allowed && inbox && account.permissions.includes(permission) && (
          <LinkButton secondary to="/reports">
            Reports
          </LinkButton>
        )}
      </div>
      <PageHeader
        title={
          allowed ? (inbox ? "Notifications" : "Reports") : "Access required"
        }
        description={account.tenant?.hospitalName ?? "MedAxis"}
      />
      {allowed &&
        (inbox ? (
          <Inbox key={access.membershipId ?? "platform"} access={access} />
        ) : (
          <Reports
            key={access.membershipId ?? "platform"}
            access={access}
            canExport={account.permissions.includes("reports.export")}
          />
        ))}
    </main>
  );
}
