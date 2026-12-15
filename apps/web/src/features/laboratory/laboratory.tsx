import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  labPermissions,
  labStages,
  labOrderInput,
  testInput,
  type LabPermission,
  type LabRecord,
  type LabStage,
} from "@medaxis/validation";
import { Navigate } from "react-router";
import { ApiError } from "@/lib/api";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton, Panel } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { EmptyState, LoadingSkeleton } from "@/components/ui/feedback";
import { fieldClass } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import type { PatientAccess } from "@/features/patients/patient-api";
import {
  State,
  statusText,
  useCursor,
  utcDate,
} from "@/features/scheduling/shared";
import * as api from "./lab-api";

const views = [
  "lab.doctor",
  "lab.coordinate",
  "lab.technician",
  "lab.verify",
  "lab.patient",
] as const;
type View = (typeof views)[number];
type Page = ReturnType<typeof useCursor>;
const stageNames: Record<View, string> = {
  "lab.doctor": "Requested tests and reports",
  "lab.coordinate": "Specimen worklist",
  "lab.technician": "Assigned tests",
  "lab.verify": "Result verification",
  "lab.patient": "My finalized reports",
};
const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The laboratory request could not be completed.";
const key = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

function Pager({
  cursor,
  next,
}: {
  cursor: Page;
  next: string | null | undefined;
}) {
  if (cursor.page === 1 && !next) return null;
  return (
    <nav aria-label="Result pages" className="flex flex-wrap gap-2">
      <SecondaryButton
        type="button"
        disabled={cursor.page === 1}
        onClick={cursor.back}
      >
        Previous page
      </SecondaryButton>
      <SecondaryButton
        type="button"
        disabled={!next}
        onClick={() => next && cursor.next(next)}
      >
        Next page
      </SecondaryButton>
    </nav>
  );
}
function QueryState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: unknown;
  retry: () => void;
}) {
  if (pending) return <LoadingSkeleton label="Loading laboratory records" />;
  if (!error) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-destructive">
        {errorText(error)}
      </p>
      <SecondaryButton type="button" onClick={retry}>
        Retry
      </SecondaryButton>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
function useAction(access: PatientAccess) {
  const client = useQueryClient();
  const [state, setState] = useState({ busy: false, error: "", success: "" });
  async function run(
    work: () => Promise<unknown>,
    success: string,
    refresh = true,
  ) {
    setState({ busy: true, error: "", success: "" });
    try {
      await work();
      if (refresh)
        await client.invalidateQueries({ queryKey: api.labKey(access) });
      setState({ busy: false, error: "", success });
    } catch (error) {
      if (refresh)
        await client.invalidateQueries({ queryKey: api.labKey(access) });
      setState({ busy: false, error: errorText(error), success: "" });
    }
  }
  return { ...state, run };
}
function Feedback({ action }: { action: ReturnType<typeof useAction> }) {
  return (
    <>
      {action.error && (
        <p role="alert" className="text-sm text-destructive">
          {action.error}
        </p>
      )}
      {action.success && (
        <p role="status" className="text-sm text-foreground">
          {action.success}
        </p>
      )}
    </>
  );
}
function CatalogPanel({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const action = useAction(access);
  const tests = useQuery({
    queryKey: [...api.labKey(access), "catalog", cursor.after],
    queryFn: ({ signal }) =>
      api.catalog(access, "lab.catalog", cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    void action.run(async () => {
      const valid = testInput.safeParse(values);
      if (!valid.success)
        throw new Error("Enter a valid code, test name, and specimen.");
      await api.createTest(access, valid.data);
      form.reset();
      cursor.reset();
    }, "Catalog test saved.");
  }
  return (
    <Panel title="Test catalog">
      <div className="grid min-w-0 gap-4 px-4 pb-4 sm:px-5">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
          <Field label="Test code">
            <input className={fieldClass} name="code" maxLength={32} required />
          </Field>
          <Field label="Test name">
            <input
              className={fieldClass}
              name="name"
              maxLength={120}
              required
            />
          </Field>
          <Field label="Specimen type">
            <input
              className={fieldClass}
              name="specimen"
              maxLength={120}
              required
            />
          </Field>
          <Field label="Result units">
            <input className={fieldClass} name="unit" maxLength={40} />
          </Field>
          <Field label="Reference range">
            <input
              className={fieldClass}
              name="referenceRange"
              maxLength={120}
            />
          </Field>
          <PrimaryButton
            type="submit"
            className="self-end justify-self-start"
            disabled={action.busy}
          >
            Add catalog test
          </PrimaryButton>
        </form>
        <Feedback action={action} />
        <QueryState
          pending={tests.isPending}
          error={tests.error}
          retry={() => void tests.refetch()}
        />
        {tests.data && (
          <ul className="divide-y divide-border">
            {tests.data.items.map((test) => (
              <li
                key={test.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 break-words">
                  <p className="font-medium">
                    {test.name} ({test.code})
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {test.specimen}
                    {test.unit && " · " + test.unit}
                    {test.referenceRange && " · " + test.referenceRange}
                  </p>
                  <State status={test.active ? "ACTIVE" : "RETIRED"} />
                </div>
                <SecondaryButton
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(
                      () => api.setTest(access, test.id, !test.active),
                      test.active ? "Test retired." : "Test activated.",
                    )
                  }
                >
                  {test.active ? "Retire test" : "Activate test"}
                </SecondaryButton>
              </li>
            ))}
          </ul>
        )}
        <Pager cursor={cursor} next={tests.data?.nextCursor} />
      </div>
    </Panel>
  );
}

function RequestPanel({
  access,
  filter,
}: {
  access: PatientAccess;
  filter: (patientId: string) => void;
}) {
  const testsPage = useCursor(),
    visitsPage = useCursor();
  const action = useAction(access);
  const [requestKey, setRequestKey] = useState(key);
  const [visitId, setVisitId] = useState("");
  const [testId, setTestId] = useState("");
  const tests = useQuery({
    queryKey: [...api.labKey(access), "active-tests", testsPage.after],
    queryFn: ({ signal }) =>
      api.catalog(access, "lab.order", testsPage.after, signal),
    gcTime: 0,
    retry: false,
  });
  const visits = useQuery({
    queryKey: [...api.labKey(access), "encounters", visitsPage.after],
    queryFn: ({ signal }) => api.encounters(access, visitsPage.after, signal),
    gcTime: 0,
    retry: false,
  });
  const selectedVisit = visits.data?.items.find((item) => item.id === visitId);
  const selectedTest = tests.data?.items.find((item) => item.id === testId);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void action.run(async () => {
      await api.requestTest(
        access,
        labOrderInput.parse({ encounterId: visitId, testId, requestKey }),
      );
      setRequestKey(key());
      setTestId("");
    }, "Laboratory test requested.");
  }
  return (
    <Panel title="Request a laboratory test">
      <div className="grid min-w-0 gap-4 px-4 pb-4 sm:px-5">
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Field label="Assigned visit">
              <select
                className={fieldClass}
                value={selectedVisit?.id ?? ""}
                required
                onChange={(event) => {
                  setVisitId(event.target.value);
                  setRequestKey(key());
                }}
              >
                <option value="">Select a visit</option>
                {visits.data?.items.map((visit) => (
                  <option key={visit.id} value={visit.id}>
                    {visit.name} ({visit.number}) · {utcDate(visit.openedAt)}
                  </option>
                ))}
              </select>
            </Field>
            <QueryState
              pending={visits.isPending}
              error={visits.error}
              retry={() => void visits.refetch()}
            />
            <Pager cursor={visitsPage} next={visits.data?.nextCursor} />
            {selectedVisit && (
              <SecondaryButton
                className="w-fit"
                type="button"
                onClick={() => filter(selectedVisit.patientId)}
              >
                Show patient history
              </SecondaryButton>
            )}
          </div>
          <div className="grid content-start gap-2">
            <Field label="Catalog test">
              <select
                className={fieldClass}
                value={selectedTest?.id ?? ""}
                required
                onChange={(event) => {
                  setTestId(event.target.value);
                  setRequestKey(key());
                }}
              >
                <option value="">Select a test</option>
                {tests.data?.items.map((test) => (
                  <option key={test.id} value={test.id}>
                    {test.name} ({test.code})
                  </option>
                ))}
              </select>
            </Field>
            <QueryState
              pending={tests.isPending}
              error={tests.error}
              retry={() => void tests.refetch()}
            />
            <Pager cursor={testsPage} next={tests.data?.nextCursor} />
          </div>
          <PrimaryButton
            type="submit"
            className="justify-self-start"
            disabled={!selectedVisit || !selectedTest || action.busy}
          >
            Request test
          </PrimaryButton>
        </form>
        <Feedback action={action} />
      </div>
    </Panel>
  );
}

function AssignForm({
  access,
  onAssign,
  busy,
}: {
  access: PatientAccess;
  onAssign: (membershipId: string) => void;
  busy: boolean;
}) {
  const cursor = useCursor();
  const staff = useQuery({
    queryKey: [...api.labKey(access), "technicians", cursor.after],
    queryFn: ({ signal }) => api.technicians(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const id = new FormData(event.currentTarget).get("technician");
        if (typeof id === "string" && id) onAssign(id);
      }}
    >
      <Field label="Technician">
        <select
          required
          className={fieldClass}
          name="technician"
          key={cursor.after}
        >
          <option value="">Select a technician</option>
          {staff.data?.items.map((tech) => (
            <option key={tech.id} value={tech.id}>
              {tech.name}
            </option>
          ))}
        </select>
      </Field>
      <Pager cursor={cursor} next={staff.data?.nextCursor} />
      <QueryState
        pending={staff.isPending}
        error={staff.error}
        retry={() => void staff.refetch()}
      />
      <SecondaryButton
        type="submit"
        className="w-fit"
        disabled={busy || !staff.data?.items.length}
      >
        Assign technician
      </SecondaryButton>
    </form>
  );
}

function OrderRow({
  access,
  view,
  row,
}: {
  access: PatientAccess;
  view: View;
  row: LabRecord;
}) {
  const action = useAction(access);
  const [assigning, setAssigning] = useState(false);
  function submit(step: string, data: object = {}) {
    void action.run(
      () =>
        api.changeOrder(access, row.id, step, {
          version: row.version,
          ...data,
        }),
      "Laboratory record updated.",
    );
  }
  return (
    <li className="grid min-w-0 gap-3 break-words py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">
            {row.test.name} ({row.test.code})
          </h3>
          <p className="text-sm text-muted-foreground">
            {row.patientName} ({row.patientNumber}) · {row.test.specimen} ·{" "}
            {utcDate(row.requestedAt)}
          </p>
        </div>
        <State status={row.stage} />
      </div>
      {row.accession && row.collectedAt && (
        <p className="text-sm text-muted-foreground">
          Specimen {row.accession} · Collected {utcDate(row.collectedAt)}
        </p>
      )}
      <dl className="grid gap-2 text-sm sm:grid-cols-3">
        {row.result !== undefined && (
          <div>
            <dt className="font-medium">Result</dt>
            <dd className="whitespace-pre-wrap">{row.result}</dd>
          </div>
        )}
        <div>
          <dt className="font-medium">Units</dt>
          <dd>{row.test.unit || "—"}</dd>
        </div>
        <div>
          <dt className="font-medium">Reference range</dt>
          <dd>{row.test.referenceRange || "—"}</dd>
        </div>
      </dl>
      {view === "lab.coordinate" && row.stage === "REQUESTED" && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit("collect", {
              accession: String(
                new FormData(event.currentTarget).get("accession") ?? "",
              ),
            });
          }}
        >
          <Field label="Specimen accession">
            <input
              className={fieldClass}
              name="accession"
              required
              maxLength={64}
              pattern="[A-Za-z0-9][A-Za-z0-9._\x2d]{0,63}"
            />
          </Field>
          <SecondaryButton
            type="submit"
            className="w-fit"
            disabled={action.busy}
          >
            Record collection
          </SecondaryButton>
        </form>
      )}
      {view === "lab.coordinate" &&
        (row.stage === "COLLECTED" || row.stage === "IN_TESTING") && (
          <>
            <SecondaryButton
              className="w-fit"
              aria-expanded={assigning}
              onClick={() => setAssigning(!assigning)}
            >
              {assigning
                ? "Close assignment"
                : row.technicianId
                  ? "Change technician"
                  : "Choose technician"}
            </SecondaryButton>
            {assigning && (
              <AssignForm
                access={access}
                busy={action.busy}
                onAssign={(membershipId) => submit("assign", { membershipId })}
              />
            )}
          </>
        )}
      {view === "lab.technician" &&
        (row.stage === "IN_TESTING" || row.stage === "RESULT_ENTERED") && (
          <form
            className="grid gap-2"
            key={row.version}
            onSubmit={(event) => {
              event.preventDefault();
              submit("result", {
                result: String(
                  new FormData(event.currentTarget).get("result") ?? "",
                ).trim(),
              });
            }}
          >
            <Field label="Test result">
              <textarea
                className={fieldClass}
                required
                maxLength={500}
                name="result"
                defaultValue={row.result}
              />
            </Field>
            <SecondaryButton
              type="submit"
              className="w-fit"
              disabled={action.busy}
            >
              Save result
            </SecondaryButton>
          </form>
        )}
      {view === "lab.verify" && row.stage === "RESULT_ENTERED" && (
        <ConfirmationDialog
          trigger={
            <SecondaryButton className="w-fit" disabled={action.busy}>
              Verify result
            </SecondaryButton>
          }
          title="Verify this result?"
          description="Confirm that you reviewed the specimen, recorded result, units, and reference range. Verification locks the result."
          confirmLabel="Confirm verification"
          onConfirm={() => submit("verify")}
        />
      )}
      {view === "lab.verify" && row.stage === "VERIFIED" && (
        <ConfirmationDialog
          trigger={
            <PrimaryButton className="w-fit" disabled={action.busy}>
              Finalize report
            </PrimaryButton>
          }
          title="Finalize this report?"
          description="Finalizing releases the verified report to the ordering doctor and the linked patient."
          confirmLabel="Confirm finalization"
          onConfirm={() => submit("finalize")}
        />
      )}
      {row.stage === "FINALIZED" &&
        (view === "lab.doctor" ||
          view === "lab.verify" ||
          view === "lab.patient") && (
          <SecondaryButton
            className="w-fit"
            disabled={action.busy}
            onClick={() =>
              void action.run(
                () => api.downloadReport(access, view, row.id),
                "PDF download started.",
                false,
              )
            }
          >
            Download PDF report
          </SecondaryButton>
        )}
      <Feedback action={action} />
    </li>
  );
}

function Queue({
  access,
  view,
  patient,
  clear,
}: {
  access: PatientAccess;
  view: View;
  patient: string;
  clear: () => void;
}) {
  const cursor = useCursor();
  const [stage, setStage] = useState<LabStage | "">("");
  const queue = useQuery({
    queryKey: [
      ...api.labKey(access),
      "orders",
      view,
      cursor.after,
      stage,
      patient,
    ],
    queryFn: ({ signal }) =>
      api.orders(access, view, cursor.after, stage, patient, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Panel title={stageNames[view]}>
      <div className="grid min-w-0 gap-4 px-4 pb-4 sm:px-5">
        {view !== "lab.patient" && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Status">
              <select
                className={fieldClass}
                value={stage}
                onChange={(event) => {
                  setStage(event.target.value as LabStage | "");
                  cursor.reset();
                }}
              >
                <option value="">All statuses</option>
                {labStages.map((item) => (
                  <option key={item} value={item}>
                    {statusText(item)}
                  </option>
                ))}
              </select>
            </Field>
            {patient && (
              <SecondaryButton onClick={clear}>
                Clear patient filter
              </SecondaryButton>
            )}
          </div>
        )}
        <QueryState
          pending={queue.isPending}
          error={queue.error}
          retry={() => void queue.refetch()}
        />
        {queue.data &&
          (queue.data.items.length ? (
            <ul className="divide-y divide-border">
              {queue.data.items.map((row) => (
                <OrderRow key={row.id} access={access} view={view} row={row} />
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No laboratory records"
              description="Records matching your access and filters will appear here."
            />
          ))}
        <Pager cursor={cursor} next={queue.data?.nextCursor} />
      </div>
    </Panel>
  );
}

function Workspace({ access }: { access: PatientAccess }) {
  const [patient, setPatient] = useState("");
  const view = views.find((permission) =>
    access.permissions.includes(permission),
  );
  const can = (permission: LabPermission) =>
    access.permissions.includes(permission);
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 sm:px-8">
      <div>
        <LinkButton to="/auth/account">Back to account</LinkButton>
      </div>
      <PageHeader title="Laboratory" description={access.tenant.hospitalName} />
      {can("lab.catalog") && <CatalogPanel access={access} />}
      {can("lab.order") && <RequestPanel access={access} filter={setPatient} />}
      {view && (
        <Queue
          key={patient}
          access={access}
          view={view}
          patient={patient}
          clear={() => setPatient("")}
        />
      )}
    </main>
  );
}

export default function Laboratory() {
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
    refetchOnMount: "always",
  });
  if (session.isPending)
    return <LoadingSkeleton label="Checking laboratory access" />;
  if (session.error instanceof ApiError && session.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  if (session.isError)
    return (
      <main className="mx-auto grid max-w-3xl gap-4 p-6">
        <QueryState
          pending={false}
          error={session.error}
          retry={() => void session.refetch()}
        />
      </main>
    );
  const account = session.data;
  if (
    !account?.tenant ||
    !labPermissions.some((permission) =>
      account.permissions.includes(permission),
    )
  )
    return (
      <main className="mx-auto grid max-w-3xl gap-4 p-6">
        <PageHeader title="Laboratory access required" />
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
        csrfToken: account.csrfToken,
        permissions: account.permissions,
      }}
    />
  );
}
