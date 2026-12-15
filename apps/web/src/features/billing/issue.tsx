import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { chargeKind, invoiceInput, type Invoice } from "@medaxis/validation";
import { fieldClass } from "@/components/ui/fields";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import type { PatientAccess } from "@/features/patients/patient-api";
import { statusText, useCursor, utcDate } from "@/features/scheduling/shared";
import {
  Field,
  MutationForm,
  NumberInput,
  Pager,
  QueryState,
  Section,
  TextInput,
  stockText,
} from "@/features/pharmacy/shared";
import * as api from "./billing-api";

type Draft = {
  kind: (typeof chargeKind.options)[number];
  sourceId: string;
  description: string;
  amountMinor?: number;
};
export function IssueInvoice({
  access,
  onIssued,
}: {
  access: PatientAccess;
  onIssued: (invoice: Invoice) => void;
}) {
  const [number, setNumber] = useState("");
  const query = useQuery({
    queryKey: [...api.key(access), "patient", number],
    queryFn: ({ signal }) => api.patient(access, number, signal),
    enabled: !!number,
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Issue patient invoice">
      <form
        className="grid max-w-lg gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = stockText(new FormData(event.currentTarget), "number")
            .trim()
            .toUpperCase();
          if (value === number) void query.refetch();
          else setNumber(value);
        }}
      >
        <TextInput name="number" label="Patient number" max={64} />
        <PrimaryButton type="submit" className="w-fit">
          Find patient
        </PrimaryButton>
      </form>
      {number && (
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => void query.refetch()}
        />
      )}
      {query.data && (
        <InvoiceLines
          key={query.data.id}
          access={access}
          patient={query.data}
          onIssued={onIssued}
        />
      )}
    </Section>
  );
}
function InvoiceLines({
  access,
  patient,
  onIssued,
}: {
  access: PatientAccess;
  patient: { id: string; name: string; number: string };
  onIssued: (invoice: Invoice) => void;
}) {
  const [lines, setLines] = useState<Draft[]>([]);
  const [kind, setKind] = useState<Draft["kind"]>("CONSULTATION");
  const cursor = useCursor();
  const sources = useQuery({
    queryKey: [...api.key(access), "sources", patient.id, kind, cursor.after],
    queryFn: ({ signal }) =>
      api.sources(access, patient.id, kind, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  const eligible =
    sources.data?.items.filter(
      (row) =>
        !lines.some((line) => line.sourceId === row.id && line.kind === kind),
    ) ?? [];
  return (
    <div className="grid min-w-0 gap-4">
      <h3 className="break-words font-semibold">
        {patient.name} · {patient.number}
      </h3>
      <div className="grid gap-3 border-b border-border pb-4">
        <Field label="Charge category">
          <select
            className={fieldClass}
            value={kind}
            onChange={(event) => {
              setKind(chargeKind.parse(event.target.value));
              cursor.reset();
            }}
          >
            {chargeKind.options.map((value) => (
              <option key={value} value={value}>
                {statusText(value)}
              </option>
            ))}
          </select>
        </Field>
        <QueryState
          pending={sources.isPending}
          error={sources.error}
          empty={sources.isSuccess && !eligible.length}
          retry={() => void sources.refetch()}
        />
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const selected = eligible.find(
              (item) => item.id === form.get("source"),
            );
            if (!selected || lines.length >= 20) return;
            setLines([
              ...lines,
              {
                kind,
                sourceId: selected.id,
                description: selected.description,
                ...(kind === "MEDICINE"
                  ? {}
                  : { amountMinor: Number(form.get("amount")) }),
              },
            ]);
            event.currentTarget.reset();
          }}
        >
          <Field label="Unbilled service">
            <select
              name="source"
              key={kind + cursor.after}
              className={fieldClass}
              required
            >
              <option value="">Select service</option>
              {eligible.map((row) => (
                <option value={row.id} key={row.id}>
                  {row.description} · {utcDate(row.at)}
                  {row.amountMinor === undefined
                    ? ""
                    : " · " +
                      row.amountMinor +
                      " " +
                      row.currency +
                      " minor units"}
                </option>
              ))}
            </select>
          </Field>
          {kind !== "MEDICINE" && (
            <NumberInput
              name="amount"
              label="Charge in currency minor units"
              min={0}
              max={1_000_000_000_000}
            />
          )}
          <SecondaryButton
            type="submit"
            className="w-fit"
            disabled={!eligible.length || lines.length >= 20}
          >
            Add charge
          </SecondaryButton>
        </form>
        <Pager cursor={cursor} next={sources.data?.nextCursor} />
      </div>
      {lines.length > 0 && (
        <ul className="divide-y divide-border">
          {lines.map((line) => (
            <li
              key={line.kind + line.sourceId}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <span>
                {line.description}
                {line.amountMinor === undefined
                  ? " · Recorded dispensing price"
                  : " · " + line.amountMinor + " minor units"}
              </span>
              <SecondaryButton
                onClick={() => setLines(lines.filter((item) => item !== line))}
              >
                Remove charge
              </SecondaryButton>
            </li>
          ))}
        </ul>
      )}
      <MutationForm
        access={access}
        invalidateKey={api.key(access)}
        label="Issue invoice"
        success="Invoice issued."
        disabled={!lines.length}
        onCommit={async (form, key) =>
          onIssued(
            await api.create(
              access,
              invoiceInput.parse({
                key,
                patientId: patient.id,
                discountMinor: Number(form.get("discount")),
                lines: lines.map(({ kind, sourceId, amountMinor }) => ({
                  kind,
                  sourceId,
                  amountMinor,
                })),
              }),
            ),
          )
        }
      >
        <input type="hidden" name="lines" value={JSON.stringify(lines)} />
        <NumberInput
          name="discount"
          label="Discount in currency minor units"
          min={0}
          max={1_000_000_000_000}
          value={0}
        />
      </MutationForm>
    </div>
  );
}
