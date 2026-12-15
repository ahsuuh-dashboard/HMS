import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { useRef, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import {
  clinicalAttachmentType,
  objectIdSchema,
  type ClinicalNoteInput,
  type ClinicalPrescriptionInput,
} from "@medaxis/validation";
import { PageHeader } from "@/components/layout/app-layout";
import {
  LinkButton,
  Panel,
  linkFocus,
} from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import {
  EmptyState,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui/feedback";
import { fieldClass, FormField } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import { loadSession, sessionKey } from "@/features/auth/auth-service";
import { ApiError } from "@/lib/api";
import { Pages, useCursor, utcDate } from "@/features/scheduling/shared";
import {
  clinicalKey,
  details,
  download,
  loadPrint,
  openVisit,
  queue,
  signEntry,
  upload,
  visits,
  type ClinicalAccess,
} from "./clinical-api";
import { EntryEditor, type DraftTarget } from "./editor";
import { DoctorCare } from "@/features/workspace/care";

const root = "/clinical";
const visitPath = (id: string) => root + "/visits/" + id;
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The clinical request could not be completed.";
function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="grid gap-3 p-4">
      <p role="alert" className="text-sm text-destructive">
        {message(error)}
      </p>
      <SecondaryButton className="w-fit" onClick={retry}>
        Retry
      </SecondaryButton>
    </div>
  );
}
function Worklist({ access }: { access: ClinicalAccess }) {
  const navigate = useNavigate();
  const current = useCursor();
  const history = useCursor();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const patient = objectIdSchema.safeParse(params.get("patient"));
  const patientId = patient.success ? patient.data : "";
  const waiting = useQuery({
    queryKey: [...clinicalKey(access), "queue", current.after],
    queryFn: ({ signal }) => queue(access, current.after, signal),
    enabled: !patientId,
    gcTime: 0,
    retry: false,
  });
  const past = useQuery({
    queryKey: [...clinicalKey(access), "visits", history.after, patientId],
    queryFn: ({ signal }) => visits(access, history.after, patientId, signal),
    gcTime: 0,
    retry: false,
  });
  async function enter(appointmentId: string) {
    setBusy(true);
    setFailure("");
    try {
      const item = await openVisit(access, appointmentId);
      void navigate(visitPath(item.id));
    } catch (error) {
      setFailure(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title={patientId ? "Patient visit history" : "Clinical visits"}
        description={
          patientId
            ? "Visits assigned to you for this patient."
            : "Open a visit from your assigned appointments or return to a previous visit."
        }
      />
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {!patientId && (
        <Panel title="Assigned appointment queue">
          {waiting.isPending ? (
            <LoadingSkeleton label="Loading assigned appointments" />
          ) : waiting.isError ? (
            <Problem
              error={waiting.error}
              retry={() => void waiting.refetch()}
            />
          ) : waiting.data.items.length === 0 ? (
            <EmptyState
              title="No eligible appointments"
              description="Assigned appointments appear here after check-in."
            />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {waiting.data.items.map((item) => (
                <li
                  key={item.appointmentId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">{item.patientNumber}</p>
                    <p className="text-muted-foreground">
                      {utcDate(item.startsAt)}
                    </p>
                  </div>
                  {access.permissions.includes("medical_records.create") && (
                    <PrimaryButton
                      disabled={busy}
                      onClick={() => void enter(item.appointmentId)}
                    >
                      Open visit
                    </PrimaryButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          {waiting.data && (
            <Pages cursor={current} next={waiting.data.nextCursor} />
          )}
        </Panel>
      )}
      <Panel
        title="Visit history"
        actions={
          patientId && (
            <Link className={linkFocus + " text-sm"} to={root}>
              All assigned visits
            </Link>
          )
        }
      >
        {past.isPending ? (
          <LoadingSkeleton label="Loading visit history" />
        ) : past.isError ? (
          <Problem error={past.error} retry={() => void past.refetch()} />
        ) : past.data.items.length === 0 ? (
          <EmptyState
            title="No recorded visits"
            description="Opened visits will appear here."
          />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {past.data.items.map((item) => (
              <li key={item.id} className="px-4 py-3 text-sm">
                <Link
                  className={linkFocus + " font-semibold"}
                  to={visitPath(item.id)}
                >
                  {item.patientName}
                </Link>
                <p className="mt-1 text-muted-foreground">
                  {item.patientNumber} · {utcDate(item.startsAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {past.data && <Pages cursor={history} next={past.data.nextCursor} />}
      </Panel>
    </>
  );
}

function EntryContent({
  content,
}: {
  content: ClinicalNoteInput | ClinicalPrescriptionInput;
}) {
  if ("narrative" in content)
    return (
      <>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          {content.narrative}
        </p>
        {content.diagnoses.length > 0 && (
          <div className="mt-3">
            <p className="font-semibold">Diagnoses</p>
            <ul className="list-inside list-disc">
              {content.diagnoses.map((item, index) => (
                <li key={index}>
                  {item.name}
                  {item.code ? " (" + item.code + ")" : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    );
  return (
    <>
      <ul className="grid gap-2">
        {content.medications.map((item, index) => (
          <li
            key={index}
            className="rounded-md border border-border p-3 [overflow-wrap:anywhere]"
          >
            <p className="font-semibold">{item.medication}</p>
            <dl className="mt-2 grid gap-1 sm:grid-cols-2">
              {(
                [
                  ["Dose", item.dose],
                  ["Route", item.route],
                  ["Frequency", item.frequency],
                  ["Duration", item.duration],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="inline font-medium">{label} </dt>
                  <dd className="inline">{value}</dd>
                </div>
              ))}
            </dl>
            {item.pharmacy && (
              <p className="mt-2">
                Authorized stock units {item.pharmacy.quantity}
              </p>
            )}
            {item.instructions && (
              <p className="mt-2 whitespace-pre-wrap">{item.instructions}</p>
            )}
          </li>
        ))}
      </ul>
      {content.instructions && (
        <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {content.instructions}
        </p>
      )}
    </>
  );
}
function Visit({ access }: { access: ClinicalAccess }) {
  const { id } = useParams();
  const cache = useQueryClient();
  const parsed = objectIdSchema.safeParse(id);
  const entries = useCursor();
  const files = useCursor();
  const [editor, setEditor] = useState<{
    kind: "notes" | "prescriptions";
    amendment?: DraftTarget;
  }>();
  const [file, setFile] = useState<File>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [signing, setSigning] = useState(false);
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState("");
  const query = useQuery({
    queryKey: [...clinicalKey(access), "visit", id, entries.after, files.after],
    queryFn: ({ signal }) =>
      details(access, parsed.data ?? "", entries.after, files.after, signal),
    enabled: parsed.success,
    gcTime: 0,
    retry: false,
  });
  if (!parsed.success)
    return (
      <EmptyState
        title="Visit unavailable"
        description="Check the visit address."
      />
    );
  if (query.isPending) return <LoadingSkeleton label="Loading visit" />;
  if (query.isError)
    return <Problem error={query.error} retry={() => void query.refetch()} />;
  const row = query.data;
  const permits = (permission: string) =>
    access.permissions.includes(permission);
  async function refresh() {
    await cache.invalidateQueries({ queryKey: clinicalKey(access) });
  }
  async function sign(entryId: string) {
    setSigning(true);
    setFailure("");
    setStatus("");
    try {
      await signEntry(access, row.id, entryId);
      await refresh();
      setStatus("Clinical entry signed.");
    } catch (error) {
      setFailure(message(error));
    } finally {
      setSigning(false);
    }
  }
  async function submitFile() {
    const type = clinicalAttachmentType.safeParse(file?.type);
    if (!file || !type.success) {
      setFailure("Choose a PDF, PNG, JPEG, or text file.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setFailure("Choose a file no larger than 2 MiB.");
      return;
    }
    setFailure("");
    setStatus("");
    setFileBusy(true);
    try {
      await upload(access, row.id, file, type.data);
      await refresh();
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = "";
      setStatus("Attachment uploaded.");
    } catch (error) {
      setFailure(message(error));
    } finally {
      setFileBusy(false);
    }
  }
  const cards = [
    ...row.notes.map((item) => ({ kind: "notes" as const, item })),
    ...row.prescriptions.map((item) => ({
      kind: "prescriptions" as const,
      item,
    })),
  ].sort((a, b) => b.item.authoredAt.localeCompare(a.item.authoredAt));
  return (
    <>
      <PageHeader
        title={row.patientName}
        description={row.patientNumber + " · " + utcDate(row.startsAt)}
        actions={
          <LinkButton secondary to={root + "?patient=" + row.patientId}>
            Patient visit history
          </LinkButton>
        }
      />
      <DoctorCare access={access} id={row.id} />
      {status && (
        <p role="status" className="text-sm text-primary">
          {status}
        </p>
      )}
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {editor && (
        <EntryEditor
          key={editor.amendment?.id ?? editor.kind}
          access={access}
          visitId={row.id}
          kind={editor.kind}
          amendment={editor.amendment}
          onSaved={async () => {
            setEditor(undefined);
            entries.reset();
            await refresh();
            setStatus("Clinical draft saved.");
          }}
          onCancel={() => setEditor(undefined)}
        />
      )}
      <Panel
        title="Notes and prescriptions"
        actions={
          permits("medical_records.create") && (
            <div className="flex flex-wrap gap-2">
              <PrimaryButton onClick={() => setEditor({ kind: "notes" })}>
                New note
              </PrimaryButton>
              <SecondaryButton
                onClick={() => setEditor({ kind: "prescriptions" })}
              >
                New prescription
              </SecondaryButton>
            </div>
          )
        }
      >
        {cards.length === 0 ? (
          <EmptyState
            title="No clinical entries"
            description="Notes and prescriptions for this visit will appear here."
          />
        ) : (
          <div className="grid gap-3 px-4 pb-4">
            {cards.map(({ item, kind }) => {
              const hasSuccessor = cards.some(
                ({ item: other }) => other.predecessorId === item.id,
              );
              const superseded = cards.some(
                ({ item: other }) =>
                  other.predecessorId === item.id && other.signedAt,
              );
              return (
                <article
                  key={item.id}
                  className="grid gap-2 rounded-md border border-border p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {kind === "notes" ? "Clinical note" : "Prescription"}
                      {item.predecessorId ? " amendment" : ""}
                    </h3>
                    <StatusBadge tone={item.signedAt ? "success" : "neutral"}>
                      {superseded
                        ? "Superseded"
                        : item.signedAt
                          ? "Signed"
                          : "Draft"}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Authored by {item.authorName} · {utcDate(item.authoredAt)}
                  </p>
                  {item.signedAt && (
                    <p className="text-xs text-muted-foreground">
                      Signed by {item.signerName} · {utcDate(item.signedAt)}
                    </p>
                  )}
                  {item.amendmentReason && (
                    <p className="text-sm [overflow-wrap:anywhere]">
                      Amendment reason {item.amendmentReason}
                    </p>
                  )}
                  <EntryContent content={item.content} />
                  <div className="flex flex-wrap gap-2">
                    {!item.signedAt && permits("medical_records.sign") && (
                      <ConfirmationDialog
                        title="Sign this clinical entry?"
                        description="Any later corrections will be recorded as amendments."
                        confirmLabel="Sign entry"
                        onConfirm={() => void sign(item.id)}
                        trigger={
                          <PrimaryButton disabled={signing}>Sign</PrimaryButton>
                        }
                      />
                    )}
                    {item.signedAt &&
                      !hasSuccessor &&
                      permits("medical_records.amend") && (
                        <SecondaryButton
                          onClick={() => {
                            if (kind === "notes" && "narrative" in item.content)
                              setEditor({
                                kind,
                                amendment: {
                                  kind,
                                  id: item.id,
                                  content: item.content,
                                },
                              });
                            if (
                              kind === "prescriptions" &&
                              "medications" in item.content
                            )
                              setEditor({
                                kind,
                                amendment: {
                                  kind,
                                  id: item.id,
                                  content: item.content,
                                },
                              });
                          }}
                        >
                          Amend
                        </SecondaryButton>
                      )}
                    {kind === "prescriptions" &&
                      item.signedAt &&
                      !superseded && (
                        <LinkButton
                          secondary
                          to={
                            visitPath(row.id) +
                            "/prescriptions/" +
                            item.id +
                            "/print"
                          }
                        >
                          Print prescription
                        </LinkButton>
                      )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <Pages cursor={entries} next={row.entriesNextCursor} />
      </Panel>
      <Panel title="Private attachments">
        {permits("medical_records.attachments.manage") && (
          <form
            className="grid gap-3 px-4 pb-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitFile();
            }}
          >
            <FormField
              label="Attachment file"
              hint="PDF, PNG, JPEG, or text. Maximum 2 MiB."
            >
              {(attrs) => (
                <input
                  {...attrs}
                  ref={fileInput}
                  type="file"
                  className={fieldClass}
                  accept=".pdf,.png,.jpg,.jpeg,.txt"
                  onChange={(event) => setFile(event.target.files?.[0])}
                />
              )}
            </FormField>
            {file && (
              <p className="text-sm [overflow-wrap:anywhere]">{file.name}</p>
            )}
            <PrimaryButton
              className="w-fit"
              disabled={!file}
              loading={fileBusy}
              type="submit"
            >
              Upload attachment
            </PrimaryButton>
          </form>
        )}
        {row.attachments.length === 0 ? (
          <EmptyState
            title="No attachments"
            description="Files linked to this visit will appear here."
          />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {row.attachments.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <span className="[overflow-wrap:anywhere]">{item.name}</span>
                <SecondaryButton
                  onClick={() => {
                    setFailure("");
                    void download(access, row.id, item.id, item.name).catch(
                      (error: unknown) => setFailure(message(error)),
                    );
                  }}
                >
                  Download
                </SecondaryButton>
              </li>
            ))}
          </ul>
        )}
        <Pages cursor={files} next={row.attachmentsNextCursor} />
      </Panel>
    </>
  );
}
function Print({ access }: { access: ClinicalAccess }) {
  const { id, entryId } = useParams();
  const visit = objectIdSchema.safeParse(id);
  const prescription = objectIdSchema.safeParse(entryId);
  const query = useQuery({
    queryKey: [...clinicalKey(access), "print", id, entryId],
    queryFn: ({ signal }) =>
      loadPrint(access, visit.data ?? "", prescription.data ?? "", signal),
    enabled: visit.success && prescription.success,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (!visit.success || !prescription.success)
    return (
      <EmptyState
        title="Prescription unavailable"
        description="Check the prescription address."
      />
    );
  if (query.isPending)
    return <LoadingSkeleton label="Loading signed prescription" />;
  if (query.isError)
    return <Problem error={query.error} retry={() => void query.refetch()} />;
  const { visit: row, prescription: item } = query.data;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <LinkButton secondary to={visitPath(row.id)}>
          Back to visit
        </LinkButton>
        <PrimaryButton onClick={() => window.print()}>Print</PrimaryButton>
      </div>
      <section className="grid gap-4 rounded-md border border-border bg-card p-5 text-sm print:border-0 print:p-0">
        <PageHeader
          title="Signed prescription"
          description={access.tenant.hospitalName}
        />
        <p className="font-semibold">
          {row.patientName} · {row.patientNumber}
        </p>
        <p>
          Signed by {item.signerName}
          {item.signedAt ? " · " + utcDate(item.signedAt) : ""}
        </p>
        <p className="break-all">Prescription ID {item.id}</p>
        <EntryContent content={item.content} />
      </section>
    </>
  );
}
export default function Clinical() {
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => loadSession(signal),
    retry: false,
    refetchOnMount: "always",
  });
  if (session.error instanceof ApiError && session.error.status === 401)
    return <Navigate to="/auth/sign-in" replace />;
  const account = session.data;
  const access =
    account?.tenant && account.permissions.includes("medical_records.view")
      ? {
          tenant: account.tenant,
          permissions: account.permissions,
          csrfToken: account.csrfToken,
        }
      : null;
  return (
    <>
      <header className="border-b border-border bg-card print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <Activity className="size-5 text-primary" aria-hidden="true" />
            <span className="font-semibold">
              {access?.tenant.hospitalName ?? "MedAxis"}
            </span>
          </div>
          <nav
            aria-label="Clinical navigation"
            className="flex gap-3 text-sm font-medium"
          >
            <Link className={linkFocus} to={root}>
              Clinical visits
            </Link>
            <Link className={linkFocus} to="/auth/account">
              Account
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-5 px-4 py-6 sm:px-6">
        {session.isPending ||
        (session.isFetching && !session.isFetchedAfterMount) ? (
          <LoadingSkeleton label="Checking clinical access" />
        ) : session.isError ? (
          <Problem error={session.error} retry={() => void session.refetch()} />
        ) : access ? (
          <Routes key={access.tenant.membershipId}>
            <Route index element={<Worklist access={access} />} />
            <Route path="visits/:id" element={<Visit access={access} />} />
            <Route
              path="visits/:id/prescriptions/:entryId/print"
              element={<Print access={access} />}
            />
            <Route
              path="*"
              element={
                <EmptyState
                  title="Clinical page unavailable"
                  description="Return to clinical visits."
                />
              }
            />
          </Routes>
        ) : (
          <EmptyState
            title="Clinical permission required"
            description="Select a hospital membership with clinical access."
            action={<LinkButton to="/auth/account">Review account</LinkButton>}
          />
        )}
      </main>
    </>
  );
}
