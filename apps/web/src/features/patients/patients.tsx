import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router";
import { objectIdSchema } from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui/feedback";
import { FilterDropdown, SearchInput } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import { ApiError } from "@/lib/api";
import {
  fetchHistory,
  fetchPatient,
  fetchPatients,
  patientKey,
  toggleStatus,
  type PatientAccess,
} from "./patient-api";
import { PatientForm } from "./patient-form";

const root = "/patients";
const errors = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Check your connection and try again.";
const dates = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const statusOptions = [
  { value: "", label: "All statuses" },
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
];
const statusLabel = (status: string) =>
  status === "ACTIVE" ? "Active" : "Inactive";
const eventLabels = {
  REGISTERED: "Patient registered",
  PROFILE_UPDATED: "Profile updated",
  STATUS_CHANGED: "Status changed",
};
const fieldLabels: Record<string, string> = {
  fullName: "Full name",
  birthDate: "Date of birth",
  sex: "Sex",
  phone: "Phone",
  address: "Address",
  emergencyName: "Emergency contact name",
  emergencyPhone: "Emergency contact phone",
};

function Status({ value }: { value: string }) {
  return (
    <StatusBadge tone={value === "ACTIVE" ? "success" : "neutral"}>
      {statusLabel(value)}
    </StatusBadge>
  );
}
function Pager({
  count,
  previous,
  next,
}: {
  count: number;
  previous?: (() => void) | undefined;
  next?: (() => void) | undefined;
}) {
  return (
    <nav
      aria-label="Patient pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3"
    >
      <p className="text-sm text-muted-foreground">Page {count}</p>
      <div className="flex flex-wrap gap-2">
        <SecondaryButton disabled={!previous} onClick={previous}>
          <ArrowLeft aria-hidden="true" className="size-4" /> Previous
        </SecondaryButton>
        <SecondaryButton disabled={!next} onClick={next}>
          Next <ArrowRight aria-hidden="true" className="size-4" />
        </SecondaryButton>
      </div>
    </nav>
  );
}
function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorState
      title="Patient information unavailable"
      description={errors(error)}
      action={
        error instanceof ApiError &&
        error.code === "PATIENT_CONTEXT_CHANGED" ? (
          <LinkButton to="/auth/account" secondary>
            Review active hospital
          </LinkButton>
        ) : (
          <SecondaryButton onClick={retry}>Retry</SecondaryButton>
        )
      }
    />
  );
}
function PermissionRequired() {
  return (
    <Panel title="Patient workspace">
      <ErrorState
        title="Permission required"
        description="Your selected hospital membership does not grant access to this page."
        action={
          <LinkButton to="/auth/account" secondary>
            Review your account
          </LinkButton>
        }
      />
    </Panel>
  );
}

function Directory({ access }: { access: PatientAccess }) {
  const canView = access.permissions.includes("patients.view");
  const canCreate = access.permissions.includes("patients.create");
  const canOpen = access.permissions.includes("patients.profile.view");
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [pages, setPages] = useState([""]);
  const after = pages.at(-1) ?? "";
  const query = useQuery({
    queryKey: [...patientKey(access), "list", q, status, after],
    queryFn: ({ signal }) =>
      fetchPatients(access, { q, status, after }, signal),
    enabled: canView,
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <PageHeader
        title="Patients"
        description="Search patient records in the selected hospital."
        actions={
          canCreate && (
            <LinkButton to={root + "/new"}>
              <Plus className="size-4" aria-hidden="true" /> Register patient
            </LinkButton>
          )
        }
      />
      {canView ? (
        <Panel title="Patient directory">
          <form
            className="grid gap-2 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-5"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(input.trim());
              setPages([""]);
            }}
          >
            <SearchInput
              label="Search patients"
              placeholder="Patient name or number"
              value={input}
              maxLength={120}
              onChange={(event) => setInput(event.target.value)}
            />
            <FilterDropdown
              label="Patient status"
              options={statusOptions}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPages([""]);
              }}
            />
            <PrimaryButton type="submit">Search</PrimaryButton>
          </form>
          {query.isPending ? (
            <LoadingSkeleton label="Loading patients" />
          ) : query.isError ? (
            <Failure error={query.error} retry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              title="No matching patients"
              description="Try a different name, patient number, or status."
            />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">
                  Hospital patient directory
                </caption>
                <thead className="border-y border-border bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Patient
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {query.data.items.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 [overflow-wrap:anywhere]">
                        {canOpen ? (
                          <Link
                            className={linkFocus + " font-semibold"}
                            to={root + "/" + row.id}
                          >
                            {row.fullName}
                          </Link>
                        ) : (
                          <span className="font-semibold">{row.fullName}</span>
                        )}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.patientNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Status value={row.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(query.data || pages.length > 1) && (
            <Pager
              count={pages.length}
              previous={
                pages.length > 1
                  ? () => setPages((all) => all.slice(0, -1))
                  : undefined
              }
              next={
                query.data?.nextCursor
                  ? () => setPages((all) => [...all, query.data.nextCursor!])
                  : undefined
              }
            />
          )}
        </Panel>
      ) : (
        <PermissionRequired />
      )}
    </>
  );
}

function History({ access, id }: { access: PatientAccess; id: string }) {
  const [pages, setPages] = useState([""]);
  const after = pages.at(-1) ?? "";
  const query = useQuery({
    queryKey: [...patientKey(access), "history", id, after],
    queryFn: ({ signal }) => fetchHistory(access, id, after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Panel title="Patient history">
      {query.isPending ? (
        <LoadingSkeleton label="Loading patient history" />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          title="No history yet"
          description="Recorded changes will appear here."
        />
      ) : (
        <ol className="divide-y divide-border border-t border-border">
          {query.data.items.map((event) => (
            <li
              key={event.id}
              className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 sm:px-5"
            >
              <div>
                <p className="text-sm font-semibold">
                  {eventLabels[event.event]}
                </p>
                {event.fields.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {event.fields
                      .map((field) => fieldLabels[field] ?? field)
                      .join(", ")}
                  </p>
                )}
                {event.status && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {statusLabel(event.status)}
                  </p>
                )}
              </div>
              <time
                className="text-xs text-muted-foreground"
                dateTime={event.occurredAt}
              >
                {dates.format(new Date(event.occurredAt))}
              </time>
            </li>
          ))}
        </ol>
      )}
      {(query.data || pages.length > 1) && (
        <Pager
          count={pages.length}
          previous={
            pages.length > 1
              ? () => setPages((all) => all.slice(0, -1))
              : undefined
          }
          next={
            query.data?.nextCursor
              ? () => setPages((all) => [...all, query.data.nextCursor!])
              : undefined
          }
        />
      )}
    </Panel>
  );
}

function RecordPage({
  access,
  id,
  edit,
}: {
  access: PatientAccess;
  id: string;
  edit: boolean;
}) {
  const cache = useQueryClient();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const query = useQuery({
    queryKey: [...patientKey(access), "profile", id],
    queryFn: ({ signal }) => fetchPatient(access, id, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: !edit,
  });
  if (query.isPending)
    return <LoadingSkeleton label="Loading patient profile" />;
  if (query.isError)
    return <Failure error={query.error} retry={() => void query.refetch()} />;
  const row = query.data;
  if (edit) return <PatientForm access={access} current={row} key={id} />;
  const fields = [
    ["Date of birth", row.birthDate],
    ["Sex", row.sex ? row.sex.toLowerCase() : null],
    ["Phone", row.phone],
    ["Address", row.address],
    ["Emergency contact", row.emergencyName],
    ["Emergency phone", row.emergencyPhone],
  ] as const;
  const verb = row.status === "ACTIVE" ? "Deactivate" : "Reactivate";
  async function updateStatus() {
    setPending(true);
    setMessage("");
    setFailure("");
    try {
      await toggleStatus(access, row);
      await cache.invalidateQueries({ queryKey: patientKey(access) });
      setMessage("Patient status updated.");
    } catch (error) {
      setFailure(errors(error));
      await query.refetch();
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <PageHeader
        title={row.fullName}
        description={row.patientNumber}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Status value={row.status} />
            {access.permissions.includes("patients.update") && (
              <LinkButton to={root + "/" + id + "/edit"} secondary>
                Edit patient
              </LinkButton>
            )}
            {access.permissions.includes("patients.status.manage") && (
              <ConfirmationDialog
                title={verb + " patient record?"}
                description="The status change will appear in patient history."
                trigger={
                  <SecondaryButton disabled={pending}>{verb}</SecondaryButton>
                }
                confirmLabel={verb}
                onConfirm={() => void updateStatus()}
              />
            )}
          </div>
        }
      />
      {message && (
        <p role="status" className="text-sm text-primary">
          {message}
        </p>
      )}
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <Panel title="Patient details">
        <dl className="grid gap-4 px-4 pb-5 sm:grid-cols-2 sm:px-5">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-sm [overflow-wrap:anywhere]">
                {value ?? "Not recorded"}
              </dd>
            </div>
          ))}
        </dl>
      </Panel>
      {access.permissions.includes("patients.history.view") && (
        <History access={access} id={id} />
      )}
    </>
  );
}

function RecordRoute({
  access,
  edit = false,
}: {
  access: PatientAccess;
  edit?: boolean;
}) {
  const { id } = useParams();
  const result = objectIdSchema.safeParse(id);
  if (!result.success)
    return (
      <ErrorState
        title="Patient record unavailable"
        description="Check the patient record address."
      />
    );
  if (
    !access.permissions.includes("patients.profile.view") ||
    (edit && !access.permissions.includes("patients.update"))
  )
    return <PermissionRequired />;
  return (
    <RecordPage
      key={result.data + String(edit)}
      access={access}
      id={result.data}
      edit={edit}
    />
  );
}

function Workspace({ access }: { access: PatientAccess }) {
  const { state } = useLocation();
  const notice =
    state &&
    typeof state === "object" &&
    "patientNotice" in state &&
    typeof state.patientNotice === "string"
      ? state.patientNotice
      : "";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold">{access.tenant.hospitalName}</p>
        <div className="flex gap-3 text-sm font-medium">
          <Link className={linkFocus} to={root}>
            Patient directory
          </Link>
          <Link className={linkFocus} to="/auth/account">
            Account
          </Link>
        </div>
      </div>
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      <Routes>
        <Route index element={<Directory access={access} />} />
        <Route
          path="new"
          element={
            access.permissions.includes("patients.create") ? (
              <PatientForm access={access} />
            ) : (
              <PermissionRequired />
            )
          }
        />
        <Route path=":id" element={<RecordRoute access={access} />} />
        <Route path=":id/edit" element={<RecordRoute access={access} edit />} />
        <Route
          path="*"
          element={
            <ErrorState
              title="Page not found"
              description="Return to the patient directory."
            />
          }
        />
      </Routes>
    </>
  );
}

export default function Patients() {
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
          <Failure error={session.error} retry={() => void session.refetch()} />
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
          <Panel title="Patient workspace">
            <EmptyState
              title="Select a hospital first"
              description="Open your account to select an authorized hospital membership."
              action={<LinkButton to="/auth/account">Open account</LinkButton>}
            />
          </Panel>
        )}
      </main>
    </>
  );
}
