import { useQuery } from "@tanstack/react-query";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton } from "@/components/layout/workspace-content";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import { QueryState } from "@/features/pharmacy/shared";
import { ApiError } from "@/lib/api";
import { HospitalDetail, PlatformDirectory } from "./platform";
import {
  Departments,
  HospitalSettings,
  Preferences,
  Roles,
  Staff,
} from "./workforce";
import type { Access } from "./admin-api";

const hospital = "/admin/hospital";
const platform = "/admin/platform";
const sections = [
  {
    path: "staff",
    title: "Staff",
    permission: "staff.manage",
    Component: Staff,
  },
  {
    path: "departments",
    title: "Departments",
    permission: "departments.manage",
    Component: Departments,
  },
  {
    path: "roles",
    title: "Roles",
    permission: "roles.manage",
    Component: Roles,
  },
  {
    path: "settings",
    title: "Hospital settings",
    permission: "settings.manage",
    Component: HospitalSettings,
  },
  {
    path: "preferences",
    title: "Preferences",
    permission: "workspace.preferences.view",
    Component: Preferences,
  },
] as const;

function Denied() {
  return (
    <div className="grid justify-items-start gap-3">
      <PageHeader
        title="Administration access required"
        description="Select the appropriate account or hospital membership."
      />
      <LinkButton to="/auth/account">Back to account</LinkButton>
    </div>
  );
}
function Tenant({
  access,
  hospitalName,
}: {
  access: Access;
  hospitalName: string;
}) {
  const available = sections.filter((section) =>
    access.permissions.includes(section.permission),
  );
  if (!available.length) return <Denied />;
  return (
    <>
      <PageHeader title="Hospital administration" description={hospitalName} />
      <nav
        className="flex flex-wrap gap-2"
        aria-label="Hospital administration"
      >
        <LinkButton secondary to="/auth/account">
          Back to account
        </LinkButton>
        {available.map((section) => (
          <LinkButton
            key={section.path}
            secondary
            to={hospital + "/" + section.path}
          >
            {section.title}
          </LinkButton>
        ))}
      </nav>
      <Routes>
        <Route
          index
          element={
            <Navigate to={hospital + "/" + available[0]?.path} replace />
          }
        />
        {available.map(({ path, Component }) => (
          <Route
            key={path}
            path={path}
            element={<Component access={access} />}
          />
        ))}
        <Route path="*" element={<Denied />} />
      </Routes>
    </>
  );
}
function Platform({ access }: { access: Access }) {
  if (!access.permissions.includes("platform.hospitals.view"))
    return <Denied />;
  return (
    <>
      <PageHeader title="Platform administration" />
      <nav
        className="flex flex-wrap gap-2"
        aria-label="Platform administration"
      >
        <LinkButton secondary to="/auth/account">
          Back to account
        </LinkButton>
        <LinkButton secondary to={platform}>
          Hospitals
        </LinkButton>
      </nav>
      <Routes>
        <Route index element={<PlatformDirectory access={access} />} />
        <Route
          path="hospitals/:id"
          element={<HospitalDetail access={access} />}
        />
        <Route
          path="*"
          element={<p role="alert">Administration page unavailable.</p>}
        />
      </Routes>
    </>
  );
}
export default function Administration() {
  const location = useLocation();
  const platformArea =
    location.pathname === platform ||
    location.pathname.startsWith(platform + "/");
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.error instanceof ApiError && query.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  const account = query.data;
  let content;
  if (query.isError || !account)
    content = (
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  else {
    const access = {
      accountId: account.account.id,
      csrfToken: account.csrfToken,
      permissions: account.permissions,
    };
    if (platformArea && account.account.accountType === "PLATFORM_ADMIN")
      content = <Platform access={access} />;
    else if (
      !platformArea &&
      account.tenant &&
      account.account.accountType === "HOSPITAL_USER"
    )
      content = (
        <Tenant
          key={account.tenant.membershipId}
          hospitalName={account.tenant.hospitalName}
          access={{
            ...access,
            hospitalId: account.tenant.hospitalId,
            membershipId: account.tenant.membershipId,
          }}
        />
      );
    else content = <Denied />;
  }
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 sm:px-8">
      {content}
    </main>
  );
}
