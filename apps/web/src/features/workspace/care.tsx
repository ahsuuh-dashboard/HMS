import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { vitalsInput } from "@medaxis/validation";
import { SecondaryButton } from "@/components/ui/buttons";
import { fieldClass } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import {
  Field,
  MutationForm,
  Pager,
  QueryState,
  Section,
  message,
} from "@/features/pharmacy/shared";
import type { PatientAccess } from "@/features/patients/patient-api";
import { useCursor, utcDate } from "@/features/scheduling/shared";
import * as api from "./workspace-api";

const measurements = [
  ["temperatureC", "Temperature", "°C", 1000],
  ["pulseBpm", "Pulse", "bpm", 1000],
  ["respiratoryRate", "Respiratory rate", "breaths/min", 1000],
  ["oxygenPercent", "Oxygen saturation", "%", 100],
  ["systolicMmHg", "Systolic pressure", "mmHg", 1000],
  ["diastolicMmHg", "Diastolic pressure", "mmHg", 1000],
] as const;

function Vitals({
  access,
  id,
  doctor,
}: {
  access: PatientAccess;
  id: string;
  doctor: boolean;
}) {
  const cursor = useCursor();
  const query = useQuery({
    queryKey: [...api.careKey(access), "vitals", id, doctor, cursor.after],
    queryFn: ({ signal }) =>
      api.vitals(access, id, doctor, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Vital observations">
      {!doctor &&
        access.permissions.includes("vitals.create") &&
        query.isSuccess && (
          <MutationForm
            access={access}
            invalidateKey={api.careKey(access)}
            label="Record observations"
            success="Vital observations recorded."
            onCommit={(form, key) => {
              const values = Object.fromEntries(
                measurements.flatMap(([field]) => {
                  const value = form.get(field);
                  return typeof value === "string" && value.trim()
                    ? [[field, Number(value)]]
                    : [];
                }),
              );
              const data = vitalsInput.safeParse({ key, ...values });
              if (!data.success)
                throw new Error(
                  data.error.issues[0]?.message ?? "Check the observations.",
                );
              return api.record(access, id, data.data);
            }}
          >
            {measurements.map(([field, label, unit, max]) => (
              <Field key={field} label={label + " (" + unit + ")"}>
                <input
                  type="number"
                  name={field}
                  className={fieldClass}
                  step="any"
                  min={0}
                  max={max}
                />
              </Field>
            ))}
          </MutationForm>
        )}
      <QueryState
        pending={query.isPending}
        error={query.error}
        empty={query.data?.items.length === 0}
        retry={() => void query.refetch()}
      />
      <ul className="divide-y divide-border">
        {query.data?.items.map((row) => (
          <li className="grid gap-2 py-3" key={row.id}>
            <p className="text-sm font-medium">
              {utcDate(row.recordedAt)} · {row.recorder}
            </p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              {measurements.map(([field, label, unit]) =>
                row.values[field] === undefined ? null : (
                  <div key={field}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>
                      {row.values[field]} {unit}
                    </dd>
                  </div>
                ),
              )}
            </dl>
          </li>
        ))}
      </ul>
      <Pager cursor={cursor} next={query.data?.nextCursor} />
    </Section>
  );
}
export function Nursing({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const [selected, setSelected] = useState("");
  const query = useQuery({
    queryKey: [...api.careKey(access), "queue", cursor.after],
    queryFn: ({ signal }) => api.queue(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  const visit = query.data?.items.find((row) => row.id === selected);
  return (
    <>
      <Section title="Assigned care visits">
        <QueryState
          pending={query.isPending}
          error={query.error}
          empty={query.data?.items.length === 0}
          retry={() => void query.refetch()}
        />
        <ul className="divide-y divide-border">
          {query.data?.items.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-start justify-between gap-3 py-3"
            >
              <div>
                <h3 className="font-medium">
                  {row.patientName} · {row.patientNumber}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {utcDate(row.startsAt)}
                </p>
              </div>
              <SecondaryButton
                aria-expanded={selected === row.id}
                onClick={() => setSelected(selected === row.id ? "" : row.id)}
              >
                {selected === row.id
                  ? "Close observations"
                  : "Open observations"}
              </SecondaryButton>
            </li>
          ))}
        </ul>
        <Pager cursor={cursor} next={query.data?.nextCursor} />
      </Section>
      {visit && (
        <Vitals key={visit.id} access={access} id={visit.id} doctor={false} />
      )}
    </>
  );
}
function Assignments({ access, id }: { access: PatientAccess; id: string }) {
  const candidates = useCursor(),
    assigned = useCursor();
  const cache = useQueryClient();
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const assignedQuery = useQuery({
    queryKey: [...api.careKey(access), "assignments", id, assigned.after],
    queryFn: ({ signal }) =>
      api.nurses(access, id, true, assigned.after, signal),
    gcTime: 0,
    retry: false,
  });
  const candidateQuery = useQuery({
    queryKey: [...api.careKey(access), "candidates", id, candidates.after],
    queryFn: ({ signal }) =>
      api.nurses(access, id, false, candidates.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Nursing assignments">
      <MutationForm
        access={access}
        invalidateKey={api.careKey(access)}
        label="Assign nurse"
        success="Nurse assigned."
        disabled={!candidateQuery.data?.items.length}
        onCommit={(form) =>
          api.assign(access, id, String(form.get("membershipId") ?? ""), true)
        }
      >
        <div className="grid gap-2">
          <Field label="Eligible nurse">
            <select
              className={fieldClass}
              name="membershipId"
              key={candidates.after}
              required
            >
              <option value="">Select nurse</option>
              {candidateQuery.data?.items.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <QueryState
            pending={candidateQuery.isPending}
            error={candidateQuery.error}
            empty={candidateQuery.data?.items.length === 0}
            retry={() => void candidateQuery.refetch()}
          />
          <Pager cursor={candidates} next={candidateQuery.data?.nextCursor} />
        </div>
      </MutationForm>
      <h3 className="font-medium">Assigned nurses</h3>
      <QueryState
        pending={assignedQuery.isPending}
        error={assignedQuery.error}
        empty={assignedQuery.data?.items.length === 0}
        retry={() => void assignedQuery.refetch()}
      />
      <ul className="divide-y divide-border">
        {assignedQuery.data?.items.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>{row.name}</span>
            <ConfirmationDialog
              trigger={
                <SecondaryButton disabled={busy}>
                  Remove assignment
                </SecondaryButton>
              }
              title={"Remove " + row.name + " from this visit?"}
              description="The nurse will lose access to this visit. Existing observations remain in the chart."
              confirmLabel="Remove assignment"
              onConfirm={() => {
                setBusy(true);
                setFailure("");
                void api
                  .assign(access, id, row.id, false)
                  .then(() =>
                    cache.invalidateQueries({ queryKey: api.careKey(access) }),
                  )
                  .catch((error: unknown) => setFailure(message(error)))
                  .finally(() => setBusy(false));
              }}
            />
          </li>
        ))}
      </ul>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <Pager cursor={assigned} next={assignedQuery.data?.nextCursor} />
    </Section>
  );
}
export function DoctorCare({
  access,
  id,
}: {
  access: PatientAccess;
  id: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SecondaryButton
        className="w-fit"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Close nursing care" : "Open nursing care"}
      </SecondaryButton>
      {open && (
        <>
          <Vitals access={access} id={id} doctor />
          {access.permissions.includes("medical_records.create") && (
            <Assignments access={access} id={id} />
          )}
        </>
      )}
    </>
  );
}
