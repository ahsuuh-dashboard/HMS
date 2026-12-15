import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  Calculator,
  ClipboardList,
  FlaskConical,
  HeartPulse,
  Pill,
  Stethoscope,
} from "lucide-react";
import { Navigate, NavLink, useParams } from "react-router";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton } from "@/components/layout/workspace-content";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import type { PatientAccess } from "@/features/patients/patient-api";
import { QueryState, Section } from "@/features/pharmacy/shared";
import { ApiError } from "@/lib/api";
import { Nursing } from "./care";
import { hospitalOverview, platformOverview } from "./workspace-api";

const roles = [
  {
    id: "platform",
    name: "Super Admin",
    icon: Building2,
    grants: ["platform.hospitals.view", "platform.reports.view"],
    tools: [
      {
        to: "/admin/platform",
        label: "Hospital administration",
        grants: ["platform.hospitals.view"],
      },
    ],
  },
  {
    id: "hospital",
    name: "Hospital Admin",
    icon: Building2,
    grants: [
      "staff.manage",
      "departments.manage",
      "roles.manage",
      "settings.manage",
    ],
    tools: [
      {
        to: "/admin/hospital/staff",
        label: "Staff and invitations",
        grants: ["staff.manage"],
      },
      {
        to: "/admin/hospital/departments",
        label: "Departments",
        grants: ["departments.manage"],
      },
      {
        to: "/admin/hospital/roles",
        label: "Roles and permissions",
        grants: ["roles.manage"],
      },
      {
        to: "/admin/hospital/settings",
        label: "Hospital settings",
        grants: ["settings.manage"],
      },
    ],
  },
  {
    id: "doctor",
    name: "Doctor",
    icon: Stethoscope,
    grants: ["medical_records.view", "lab.doctor"],
    tools: [
      {
        to: "/clinical",
        label: "Assigned visits and prescriptions",
        grants: ["medical_records.view"],
      },
      {
        to: "/laboratory",
        label: "Laboratory requests and reports",
        grants: ["lab.doctor"],
      },
    ],
  },
  {
    id: "reception",
    name: "Receptionist",
    icon: ClipboardList,
    grants: ["patients.create", "appointments.create", "appointments.manage"],
    tools: [
      {
        to: "/patients",
        label: "Patient registration and directory",
        grants: ["patients.view"],
      },
      {
        to: "/scheduling",
        label: "Appointment scheduling and check-in",
        grants: ["appointments.view"],
      },
    ],
  },
  {
    id: "nurse",
    name: "Nurse",
    icon: HeartPulse,
    grants: ["vitals.view"],
    tools: [],
  },
  {
    id: "pharmacy",
    name: "Pharmacist",
    icon: Pill,
    grants: ["inventory.view"],
    tools: [
      {
        to: "/pharmacy",
        label: "Dispensing and stock",
        grants: ["inventory.view"],
      },
    ],
  },
  {
    id: "laboratory",
    name: "Lab Technician",
    icon: FlaskConical,
    grants: ["lab.technician"],
    tools: [
      {
        to: "/laboratory",
        label: "Assigned tests and result entry",
        grants: ["lab.technician"],
      },
    ],
  },
  {
    id: "accounting",
    name: "Accountant",
    icon: Calculator,
    grants: ["billing.view"],
    tools: [
      {
        to: "/billing",
        label: "Invoices, payments, and refunds",
        grants: ["billing.view"],
      },
      {
        to: "/billing/revenue",
        label: "Daily revenue report",
        grants: ["billing.view"],
      },
    ],
  },
] as const;

function Overview({
  role,
  access,
  identity,
}: {
  role: "hospital" | "platform";
  access: PatientAccess | null;
  identity: string;
}) {
  const query = useQuery({
    queryKey: [
      "workspace-overview",
      identity,
      access?.tenant.hospitalId,
      access?.tenant.membershipId,
      role,
    ],
    queryFn: ({ signal }) =>
      access ? hospitalOverview(access, signal) : platformOverview(signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section
      title={role === "platform" ? "Platform overview" : "Hospital overview"}
    >
      <QueryState
        pending={query.isPending}
        error={query.error}
        empty={query.data?.metrics.length === 0}
        retry={() => void query.refetch()}
      />
      {query.data && (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {query.data.metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-md border border-border px-4 py-3"
            >
              <dt className="text-sm text-muted-foreground">{metric.label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {metric.count}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Section>
  );
}

export default function Workspaces() {
  const { role } = useParams();
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.error instanceof ApiError && query.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  const account = query.data;
  if (!account || query.isError)
    return (
      <main className="mx-auto max-w-3xl p-6">
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      </main>
    );
  const platform = account.account.accountType === "PLATFORM_ADMIN";
  const available = roles.filter(
    (entry) =>
      (platform
        ? entry.id === "platform"
        : !!account.tenant && entry.id !== "platform") &&
      entry.grants.some((permission) =>
        account.permissions.includes(permission),
      ),
  );
  if (!role && available[0])
    return <Navigate to={"/workspace/" + available[0].id} replace />;
  const selected = available.find((entry) => entry.id === role);
  const access = account.tenant
    ? {
        tenant: account.tenant,
        csrfToken: account.csrfToken,
        permissions: account.permissions,
      }
    : null;
  return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <Activity
            className="size-5 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span className="break-words font-semibold">
            {access?.tenant.hospitalName ?? "MedAxis"}
          </span>
        </div>
        <LinkButton to="/auth/account" secondary>
          Back to account
        </LinkButton>
      </header>
      <nav aria-label="Role workspaces" className="flex flex-wrap gap-2">
        {available.map(({ id, name, icon: Icon }) => (
          <NavLink
            key={id}
            to={"/workspace/" + id}
            className={({ isActive }) =>
              "inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
              (isActive
                ? "border-primary bg-muted text-primary"
                : "border-border bg-card hover:bg-muted")
            }
          >
            <Icon aria-hidden="true" className="size-4" />
            {name}
          </NavLink>
        ))}
      </nav>
      {selected ? (
        <>
          <PageHeader title={selected.name + " workspace"} />
          {selected.id === "platform" &&
            account.permissions.includes("platform.reports.view") && (
              <Overview
                role="platform"
                access={null}
                identity={account.account.id}
              />
            )}
          {selected.id === "hospital" &&
            access &&
            account.permissions.includes("workspace.view") && (
              <Overview
                role="hospital"
                access={access}
                identity={account.account.id}
              />
            )}
          {selected.id === "nurse" && access && (
            <Nursing key={access.tenant.membershipId} access={access} />
          )}
          {selected.tools.length > 0 && (
            <Section title="Available workflows">
              <div className="flex flex-wrap gap-3">
                {selected.tools
                  .filter((tool) =>
                    tool.grants.every((permission) =>
                      account.permissions.includes(permission),
                    ),
                  )
                  .map((tool) => (
                    <LinkButton secondary key={tool.to} to={tool.to}>
                      {tool.label}
                    </LinkButton>
                  ))}
              </div>
            </Section>
          )}
        </>
      ) : (
        <PageHeader
          title="Workspace access required"
          description="Select an authorized hospital membership or an available role workspace."
        />
      )}
    </main>
  );
}
