import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";
import { PageHeader } from "@/components/layout/app-layout";
import {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";
import { EmptyState, LoadingSkeleton } from "@/components/ui/feedback";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import { ApiError } from "@/lib/api";
import {
  AppointmentList,
  AppointmentRecordPage,
  BookingForm,
} from "./appointments";
import { DoctorForm, DoctorList, DoctorRecord } from "./doctors";
import { BookingRequests } from "./booking-requests";
import { Problem } from "./shared";
import type { ScheduleAccess } from "./scheduling-api";

const root = "/scheduling";
function Restricted() {
  return (
    <Panel title="Scheduling workspace">
      <EmptyState
        title="Permission required"
        description="Select an authorized hospital membership."
        action={
          <LinkButton secondary to="/auth/account">
            Review account
          </LinkButton>
        }
      />
    </Panel>
  );
}
function Workspace({ access }: { access: ScheduleAccess }) {
  const { state } = useLocation();
  const notice =
    state &&
    typeof state === "object" &&
    "notice" in state &&
    typeof state.notice === "string"
      ? state.notice
      : "";
  const allowed = (...permissions: string[]) =>
    permissions.every((permission) => access.permissions.includes(permission));
  const doctors = allowed("doctors.view");
  const appointments = allowed("appointments.view");
  const requests = allowed("appointments.create");
  return (
    <>
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold">{access.tenant.hospitalName}</p>
        <nav
          aria-label="Scheduling navigation"
          className="flex flex-wrap gap-3 text-sm font-medium"
        >
          {doctors && (
            <Link to={root + "/doctors"} className={linkFocus}>
              Doctors
            </Link>
          )}
          {appointments && (
            <Link to={root + "/appointments"} className={linkFocus}>
              Appointments
            </Link>
          )}
          {requests && (
            <Link to={root + "/requests"} className={linkFocus}>
              Booking requests
            </Link>
          )}
          <Link to="/auth/account" className={linkFocus}>
            Account
          </Link>
        </nav>
      </div>
      <Routes>
        <Route
          index
          element={
            appointments ? (
              <Navigate to={root + "/appointments"} replace />
            ) : doctors ? (
              <Navigate to={root + "/doctors"} replace />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="doctors"
          element={doctors ? <DoctorList access={access} /> : <Restricted />}
        />
        <Route
          path="doctors/new"
          element={
            allowed("doctors.view", "doctors.manage") ? (
              <DoctorForm access={access} />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="doctors/:id"
          element={doctors ? <DoctorRecord access={access} /> : <Restricted />}
        />
        <Route
          path="doctors/:id/edit"
          element={
            allowed("doctors.view", "doctors.manage") ? (
              <DoctorRecord access={access} edit />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="requests"
          element={
            requests ? <BookingRequests access={access} /> : <Restricted />
          }
        />
        <Route
          path="appointments"
          element={
            appointments ? <AppointmentList access={access} /> : <Restricted />
          }
        />
        <Route
          path="appointments/new"
          element={
            allowed(
              "appointments.view",
              "appointments.create",
              "doctors.view",
              "patients.view",
            ) ? (
              <BookingForm access={access} />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="appointments/:id"
          element={
            appointments ? (
              <AppointmentRecordPage access={access} />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="appointments/:id/reschedule"
          element={
            allowed(
              "appointments.view",
              "appointments.manage",
              "doctors.view",
            ) ? (
              <AppointmentRecordPage access={access} edit />
            ) : (
              <Restricted />
            )
          }
        />
        <Route
          path="*"
          element={<PageHeader title="Scheduling page unavailable" />}
        />
      </Routes>
    </>
  );
}
export default function Scheduling() {
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
    refetchOnMount: "always",
  });
  if (session.error instanceof ApiError && session.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  const account = session.data;
  return (
    <>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Activity aria-hidden="true" className="size-5" />
          </span>
          <span className="font-semibold">MedAxis</span>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-5 px-4 py-6 sm:px-6">
        {session.isPending ||
        (session.isFetching && !session.isFetchedAfterMount) ? (
          <LoadingSkeleton label="Checking hospital access" />
        ) : session.isError ? (
          <Problem error={session.error} retry={() => void session.refetch()} />
        ) : account?.tenant ? (
          <Workspace
            key={account.tenant.membershipId}
            access={{
              tenant: account.tenant,
              permissions: account.permissions,
              csrfToken: account.csrfToken,
            }}
          />
        ) : (
          <Restricted />
        )}
      </main>
    </>
  );
}
