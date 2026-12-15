import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router";
import { Boxes } from "lucide-react";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton } from "@/components/layout/workspace-content";
import { SecondaryButton } from "@/components/ui/buttons";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import type { PatientAccess } from "@/features/patients/patient-api";
import { ApiError } from "@/lib/api";
import { Catalogue, Purchase, SupplierDirectory } from "./catalogue";
import { Alerts, Batches, Dispense, Ledger } from "./operations";
import { QueryState } from "./shared";

const tabs = [
  { name: "Batches", component: Batches, permission: "inventory.view" },
  { name: "Catalog", component: Catalogue, permission: "inventory.view" },
  {
    name: "Suppliers",
    component: SupplierDirectory,
    permission: "inventory.manage",
  },
  { name: "Purchases", component: Purchase, permission: "inventory.manage" },
  { name: "Dispensing", component: Dispense, permission: "pharmacy.dispense" },
  { name: "Ledger", component: Ledger, permission: "inventory.view" },
  { name: "Alerts", component: Alerts, permission: "inventory.view" },
] as const;

function Workspace({ access }: { access: PatientAccess }) {
  const [selected, setSelected] =
    useState<(typeof tabs)[number]["name"]>("Batches");
  const available = tabs.filter((tab) =>
    access.permissions.includes(tab.permission),
  );
  const active = available.find((tab) => tab.name === selected) ?? available[0];
  return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Boxes className="size-5 text-primary" aria-hidden="true" />
          {access.tenant.hospitalName}
        </div>
        <LinkButton to="/auth/account" secondary>
          Back to account
        </LinkButton>
      </div>
      <PageHeader title="Pharmacy and inventory" />
      <nav aria-label="Pharmacy sections" className="flex flex-wrap gap-2">
        {available.map((tab) => (
          <SecondaryButton
            key={tab.name}
            aria-pressed={active?.name === tab.name}
            className={
              active?.name === tab.name
                ? "border-primary bg-muted text-primary"
                : ""
            }
            onClick={() => setSelected(tab.name)}
          >
            {tab.name}
          </SecondaryButton>
        ))}
      </nav>
      {active && <active.component access={access} />}
    </main>
  );
}

export default function Pharmacy() {
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    refetchOnMount: "always",
    retry: false,
  });
  if (session.error instanceof ApiError && session.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  if (session.isPending || session.isError)
    return (
      <main className="mx-auto max-w-3xl p-6">
        <QueryState
          pending={session.isPending}
          error={session.error}
          retry={() => void session.refetch()}
        />
      </main>
    );
  const account = session.data;
  if (!account.tenant || !account.permissions.includes("inventory.view"))
    return (
      <main className="mx-auto grid max-w-3xl gap-4 p-6">
        <PageHeader title="Pharmacy access required" />
        <div>
          <LinkButton to="/auth/account">Back to account</LinkButton>
        </div>
      </main>
    );
  return (
    <Workspace
      key={account.tenant.membershipId}
      access={{
        tenant: account.tenant,
        permissions: account.permissions,
        csrfToken: account.csrfToken,
      }}
    />
  );
}
