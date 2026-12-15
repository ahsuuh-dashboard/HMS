import {
  ArrowUpRight,
  CalendarDays,
  CircleCheck,
  HeartPulse,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router";
import { Panel, linkFocus } from "@/components/layout/workspace-content";
import { EmptyState } from "@/components/ui/feedback";
import {
  dashboardLinks,
  hospitalRoot,
  type Capability,
  type PreviewRecord,
} from "./hospital-data";
import { HospitalPageHeader, RecordStatus } from "./hospital-ui";

const quickLinks = [
  { key: "staff", label: "Staff management" },
  { key: "appointments", label: "Appointments" },
  { key: "inventory", label: "Inventory" },
  { key: "reports", label: "Reports" },
] as const;

export function HospitalDashboard({
  name,
  capabilities,
  getRows,
}: {
  name: string;
  capabilities: ReadonlySet<Capability>;
  getRows: (key: Capability) => PreviewRecord[];
}) {
  const canAccess = (key: Capability) => capabilities.has(key);
  const appointments = canAccess("appointments") ? getRows("appointments") : [];
  const patients = canAccess("patients") ? getRows("patients") : [];
  const today = appointments.filter(
    (row) =>
      row.value.startsWith("11 Dec 2026") || row.value.startsWith("2026-12-11"),
  );
  const staff = canAccess("staff") ? getRows("staff") : [];
  const metrics = [
    {
      label: "Appointments today",
      value: today.filter(
        (row) => row.status !== "Cancelled" && row.status !== "Draft",
      ).length,
      icon: CalendarDays,
      show: canAccess("appointments"),
    },
    {
      label: "Checked in",
      value: today.filter((row) => row.status === "Checked in").length,
      icon: CircleCheck,
      show: canAccess("appointments"),
    },
    {
      label: "Active patient records",
      value: patients.filter((row) => row.status === "Active").length,
      icon: HeartPulse,
      show: canAccess("patients"),
    },
    {
      label: "Active staff",
      value: staff.filter((row) => row.status === "Active").length,
      icon: ShieldCheck,
      show: canAccess("staff"),
    },
  ].filter(({ show }) => show);

  const queues = [
    {
      key: "medical-records",
      title: "Documentation in progress",
      open: (row: PreviewRecord) => row.status !== "Completed",
    },
    {
      key: "laboratory",
      title: "Laboratory samples pending",
      open: (row: PreviewRecord) => row.status !== "Completed",
    },
    {
      key: "inventory",
      title: "Stock exceptions",
      open: (row: PreviewRecord) => row.status !== "In stock",
    },
    {
      key: "billing",
      title: "Open invoices",
      open: (row: PreviewRecord) => row.status !== "Paid",
    },
  ] as const;
  const permittedQueues = queues.filter(({ key }) => canAccess(key));

  return (
    <>
      <HospitalPageHeader
        title="Dashboard"
        description={name + " · Friday, 11 December 2026 (sample day)"}
      />
      <dl
        aria-label="Hospital metrics"
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        {metrics.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="min-w-0 rounded-[var(--radius)] border border-border bg-card p-4 shadow-sm"
          >
            <span className="mb-3 grid size-8 place-items-center rounded-md bg-accent text-accent-foreground">
              <Icon aria-hidden="true" className="size-4" />
            </span>
            <dt className="text-xs font-medium leading-5 text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-2xl leading-none font-semibold tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)]">
        {canAccess("appointments") && (
          <Panel
            title="Today’s appointment queue"
            subtitle="Sample arrivals and bookings"
            actions={
              <Link
                to={hospitalRoot + "/appointments"}
                className={linkFocus + " text-sm font-semibold"}
              >
                View appointments
              </Link>
            }
          >
            {today.length > 0 ? (
              <ul className="divide-y divide-border border-t border-border">
                {today.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold [overflow-wrap:anywhere]">
                        {row.name}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.area} · {row.value.slice(-5)}
                      </p>
                    </div>
                    <RecordStatus status={row.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No sample appointments"
                description="Appointments will appear here when available for the sample day."
              />
            )}
          </Panel>
        )}
        {permittedQueues.length > 0 && (
          <Panel
            title="Operations to review"
            subtitle="Open items in the sample workspace"
          >
            <ul className="divide-y divide-border border-t border-border">
              {permittedQueues.map(({ key, title, open }) => {
                const entries = getRows(key).filter(open);
                const count =
                  key === "laboratory"
                    ? entries.reduce(
                        (total, row) => total + Number(row.value),
                        0,
                      )
                    : entries.length;
                return (
                  <li key={key}>
                    <Link
                      to={hospitalRoot + "/" + key}
                      className={
                        linkFocus +
                        " flex items-center justify-between gap-3 px-4 py-3.5 text-sm font-medium sm:px-5"
                      }
                    >
                      {title}
                      <span className="inline-flex shrink-0 items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                        {count}
                        <ArrowUpRight
                          aria-hidden="true"
                          className="size-3.5 text-muted-foreground"
                        />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </div>
      <Panel title="Quick links">
        <ul className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5">
          {quickLinks
            .filter(({ key }) => canAccess(key))
            .map(({ key, label }) => {
              const Icon = dashboardLinks[key];
              return (
                <li key={key}>
                  <Link
                    to={hospitalRoot + "/" + key}
                    className={
                      linkFocus +
                      " inline-flex min-h-10 items-center gap-2 border border-border px-3 text-sm font-semibold hover:bg-muted"
                    }
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </Link>
                </li>
              );
            })}
        </ul>
      </Panel>
    </>
  );
}
