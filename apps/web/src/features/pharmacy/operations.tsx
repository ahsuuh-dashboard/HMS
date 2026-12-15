import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  adjustmentInput,
  dispenseInput,
  objectIdSchema,
  returnInput,
  saleInput,
  stockKinds,
  type StockBatch,
  type StockMovement,
} from "@medaxis/validation";
import { fieldClass } from "@/components/ui/fields";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { StatusBadge } from "@/components/ui/feedback";
import type { PatientAccess } from "@/features/patients/patient-api";
import { statusText, useCursor, utcDate } from "@/features/scheduling/shared";
import * as api from "./pharmacy-api";
import {
  Field,
  MutationForm,
  NumberInput,
  Pager,
  QueryState,
  Section,
  TextInput,
  stockText,
} from "./shared";

function BatchDetails({ batch }: { batch: StockBatch }) {
  return (
    <div className="min-w-0 break-words">
      <h3 className="font-medium">{batch.medicineName}</h3>
      <p className="text-sm text-muted-foreground">
        Batch {batch.lot} · Expiry {batch.expiry}
      </p>
      <p className="text-sm text-muted-foreground">
        {batch.expired ? "Expired stock" : "Available"} {batch.available} ·
        Quarantined {batch.quarantined}
      </p>
    </div>
  );
}
function BatchRow({ access, row }: { access: PatientAccess; row: StockBatch }) {
  const [mode, setMode] = useState<"sale" | "adjust" | "">("");
  const canSell =
    access.permissions.includes("pharmacy.sell") &&
    row.active &&
    !row.prescriptionRequired &&
    !row.expired &&
    row.available > 0;
  const canAdjust = access.permissions.includes("inventory.adjust");
  return (
    <li className="grid gap-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <BatchDetails batch={row} />
        {row.expired && <StatusBadge tone="danger">Expired</StatusBadge>}
      </div>
      <div className="flex flex-wrap gap-2">
        {(canSell || mode === "sale") && (
          <SecondaryButton
            aria-expanded={mode === "sale"}
            onClick={() => setMode(mode === "sale" ? "" : "sale")}
          >
            {mode === "sale" ? "Cancel sale" : "Record sale"}
          </SecondaryButton>
        )}
        {canAdjust && (
          <SecondaryButton
            aria-expanded={mode === "adjust"}
            onClick={() => setMode(mode === "adjust" ? "" : "adjust")}
          >
            {mode === "adjust" ? "Cancel adjustment" : "Adjust stock"}
          </SecondaryButton>
        )}
      </div>
      {mode === "sale" && (
        <MutationForm
          access={access}
          label="Post sale"
          success="Sale posted to the stock ledger."
          disabled={!canSell}
          onCommit={(data, key) =>
            api.post(
              access,
              "sales",
              saleInput.parse({
                key,
                batchId: row.id,
                quantity: Number(data.get("quantity")),
              }),
            )
          }
        >
          <NumberInput
            name="quantity"
            label="Stock units sold"
            max={Math.max(1, Math.min(row.available, 1_000_000))}
          />
        </MutationForm>
      )}
      {canAdjust && mode === "adjust" && (
        <MutationForm
          access={access}
          label="Post adjustment"
          success="Adjustment posted to the stock ledger."
          onCommit={(data, key) =>
            api.post(
              access,
              "adjustments",
              adjustmentInput.parse({
                key,
                batchId: row.id,
                quantity: Number(data.get("quantity")),
                direction: data.get("direction"),
                reason: stockText(data, "reason"),
              }),
            )
          }
        >
          <Field label="Adjustment direction">
            <select name="direction" className={fieldClass} required>
              <option value="">Choose adjustment</option>
              {!row.expired && row.active && (
                <option value="ADD">Add available stock</option>
              )}
              <option value="REMOVE">Remove unquarantined stock</option>
              <option value="REMOVE_QUARANTINE">
                Remove quarantined stock
              </option>
            </select>
          </Field>
          <NumberInput name="quantity" label="Adjustment units" />
          <TextInput name="reason" label="Reason for adjustment" max={300} />
        </MutationForm>
      )}
    </li>
  );
}
export function Batches({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const result = useQuery({
    queryKey: [...api.pharmacyKey(access), "batches", cursor.after],
    queryFn: ({ signal }) => api.batches(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Stock batches">
      <QueryState
        pending={result.isPending}
        error={result.error}
        empty={result.data?.items.length === 0}
        retry={() => void result.refetch()}
      />
      <ul className="divide-y divide-border">
        {result.data?.items.map((row) => (
          <BatchRow key={row.id} access={access} row={row} />
        ))}
      </ul>
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </Section>
  );
}

function MovementRow({
  access,
  row,
}: {
  access: PatientAccess;
  row: StockMovement;
}) {
  const [open, setOpen] = useState(false);
  const remaining = row.quantity - row.returned;
  const canReturn =
    (row.kind === "DISPENSE" || row.kind === "SALE") &&
    remaining > 0 &&
    access.permissions.includes("pharmacy.return");
  return (
    <li className="grid gap-2 break-words py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium">
            {statusText(row.kind)} · {row.medicineName}
          </h3>
          <p className="text-sm text-muted-foreground">
            Batch {row.lot} · {row.quantity} units · {utcDate(row.createdAt)}
          </p>
          <p className="text-sm text-muted-foreground">
            Stock change {row.availableDelta} · Quarantine change{" "}
            {row.quarantineDelta}
          </p>
        </div>
        {(canReturn || open) && (
          <SecondaryButton aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Cancel return" : "Record return"}
          </SecondaryButton>
        )}
      </div>
      <dl className="grid gap-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Movement ID</dt>
          <dd className="break-all">{row.id}</dd>
        </div>
        {row.currency && row.unitPriceMinor !== undefined && (
          <div>
            <dt className="font-medium">Unit amount</dt>
            <dd>
              {row.unitPriceMinor} minor units ({row.currency})
            </dd>
          </div>
        )}
        {row.purchaseReference && (
          <div>
            <dt className="font-medium">Purchase reference</dt>
            <dd>{row.purchaseReference}</dd>
          </div>
        )}
        {row.reason && (
          <div>
            <dt className="font-medium">Reason</dt>
            <dd>{row.reason}</dd>
          </div>
        )}
        {row.originalId && (
          <div>
            <dt className="font-medium">Original issue</dt>
            <dd className="break-all">{row.originalId}</dd>
          </div>
        )}
        {row.returned > 0 && (
          <div>
            <dt className="font-medium">Units returned</dt>
            <dd>{row.returned}</dd>
          </div>
        )}
      </dl>
      {open && (
        <MutationForm
          access={access}
          label="Post return to quarantine"
          success="Return posted to quarantine."
          disabled={!canReturn}
          onCommit={(data, key) =>
            api.post(
              access,
              "returns",
              returnInput.parse({
                key,
                movementId: row.id,
                quantity: Number(data.get("quantity")),
                reason: stockText(data, "reason"),
              }),
            )
          }
        >
          <NumberInput
            name="quantity"
            label="Returned stock units"
            max={Math.max(1, remaining)}
          />
          <TextInput name="reason" label="Reason for return" max={300} />
        </MutationForm>
      )}
    </li>
  );
}
export function Ledger({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const [kind, setKind] = useState("");
  const result = useQuery({
    queryKey: [...api.pharmacyKey(access), "ledger", cursor.after, kind],
    queryFn: ({ signal }) => api.moves(access, cursor.after, kind, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Section title="Stock movement ledger">
      <div className="w-fit">
        <Field label="Movement type">
          <select
            className={fieldClass}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              cursor.reset();
            }}
          >
            <option value="">All movement types</option>
            {stockKinds.map((item) => (
              <option key={item} value={item}>
                {statusText(item)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <QueryState
        pending={result.isPending}
        error={result.error}
        empty={result.data?.items.length === 0}
        retry={() => void result.refetch()}
      />
      <ul className="divide-y divide-border">
        {result.data?.items.map((row) => (
          <MovementRow key={row.id} access={access} row={row} />
        ))}
      </ul>
      <Pager cursor={cursor} next={result.data?.nextCursor} />
    </Section>
  );
}
export function Alerts({ access }: { access: PatientAccess }) {
  const low = useCursor(),
    expired = useCursor();
  const stock = useQuery({
    queryKey: [...api.pharmacyKey(access), "low-stock", low.after],
    queryFn: ({ signal }) => api.lowStock(access, low.after, signal),
    gcTime: 0,
    retry: false,
  });
  const past = useQuery({
    queryKey: [...api.pharmacyKey(access), "expired", expired.after],
    queryFn: ({ signal }) =>
      api.batches(access, expired.after, signal, { expired: true }),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <Section title="Low-stock alerts">
        <QueryState
          pending={stock.isPending}
          error={stock.error}
          empty={stock.data?.items.length === 0}
          retry={() => void stock.refetch()}
        />
        <ul className="divide-y divide-border">
          {stock.data?.items.map((row) => (
            <li key={row.id} className="break-words py-3">
              <h3 className="font-medium">
                {row.name} ({row.code})
              </h3>
              <p className="text-sm text-muted-foreground">
                {row.available} available · Threshold {row.threshold}
              </p>
            </li>
          ))}
        </ul>
        <Pager cursor={low} next={stock.data?.nextCursor} />
      </Section>
      <Section title="Expired batch alerts">
        <QueryState
          pending={past.isPending}
          error={past.error}
          empty={past.data?.items.length === 0}
          retry={() => void past.refetch()}
        />
        <ul className="divide-y divide-border">
          {past.data?.items.map((row) => (
            <li key={row.id} className="py-3">
              <BatchDetails batch={row} />
            </li>
          ))}
        </ul>
        <Pager cursor={expired} next={past.data?.nextCursor} />
      </Section>
    </>
  );
}
function DispenseForm({
  access,
  medicineId,
  prescriptionId,
  remaining,
}: {
  access: PatientAccess;
  medicineId: string;
  prescriptionId: string;
  remaining: number;
}) {
  const cursor = useCursor();
  const result = useQuery({
    queryKey: [
      ...api.pharmacyKey(access),
      "dispense-batches",
      medicineId,
      cursor.after,
    ],
    queryFn: ({ signal }) =>
      api.batches(access, cursor.after, signal, { medicineId }),
    gcTime: 0,
    retry: false,
  });
  const eligible =
    result.data?.items.filter(
      (batch) => batch.active && !batch.expired && batch.available > 0,
    ) ?? [];
  const [selected, setSelected] = useState("");
  const selectedBatch = eligible.find((row) => row.id === selected);
  return (
    <MutationForm
      access={access}
      label="Dispense selected units"
      success="Dispensing posted to the stock ledger."
      disabled={!selectedBatch || remaining === 0}
      onCommit={(data, key) =>
        api.post(
          access,
          "dispenses",
          dispenseInput.parse({
            key,
            prescriptionId,
            batchId: stockText(data, "batch"),
            quantity: Number(data.get("quantity")),
          }),
        )
      }
      keepValues
    >
      <div className="grid gap-2">
        <Field label="Available batch">
          <select
            name="batch"
            required
            className={fieldClass}
            value={selectedBatch?.id ?? ""}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose batch</option>
            {eligible.map((item) => (
              <option key={item.id} value={item.id}>
                {item.lot} · Expiry {item.expiry} · {item.available} available
              </option>
            ))}
          </select>
        </Field>
        <QueryState
          pending={result.isPending}
          error={result.error}
          empty={result.isSuccess && !eligible.length}
          retry={() => void result.refetch()}
        />
        <Pager cursor={cursor} next={result.data?.nextCursor} />
      </div>
      <NumberInput
        name="quantity"
        label="Units to dispense"
        max={Math.max(
          1,
          Math.min(remaining, selectedBatch?.available ?? remaining),
        )}
      />
    </MutationForm>
  );
}
export function Dispense({ access }: { access: PatientAccess }) {
  const [id, setId] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const result = useQuery({
    queryKey: [...api.pharmacyKey(access), "prescription", id],
    queryFn: ({ signal }) => api.prescription(access, id, signal),
    enabled: !!id,
    retry: false,
    gcTime: 0,
  });
  return (
    <Section title="Dispense a signed prescription">
      <form
        className="grid max-w-lg gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const checked = objectIdSchema.safeParse(
            stockText(new FormData(event.currentTarget), "prescription").trim(),
          );
          setOpen("");
          if (!checked.success) {
            setError(
              "Enter the prescription ID shown on the signed prescription.",
            );
            setId("");
            return;
          }
          setError("");
          if (id === checked.data) void result.refetch();
          else setId(checked.data);
        }}
      >
        <TextInput
          name="prescription"
          label="Signed prescription ID"
          max={24}
        />
        <PrimaryButton type="submit" className="w-fit">
          Find prescription
        </PrimaryButton>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
      {id && (
        <QueryState
          pending={result.isPending}
          error={result.error}
          retry={() => void result.refetch()}
        />
      )}
      {result.data && (
        <div className="grid gap-3 break-words">
          <div>
            <h3 className="font-semibold">{result.data.patientName}</h3>
            <p className="text-sm text-muted-foreground">
              {result.data.patientNumber} · Signed by {result.data.signer} ·{" "}
              {utcDate(result.data.signedAt)}
            </p>
            {result.data.instructions && (
              <p className="mt-2 text-sm whitespace-pre-wrap">
                {result.data.instructions}
              </p>
            )}
          </div>
          <ul className="divide-y divide-border">
            {result.data.medications.map((item, index) => (
              <li className="grid gap-2 py-3" key={item.medicineId ?? index}>
                <h4 className="font-medium">{item.medication}</h4>
                <dl className="grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="font-medium">Dose</dt>
                    <dd>{item.dose}</dd>
                  </div>
                  <div>
                    <dt className="font-medium">Route</dt>
                    <dd>{item.route}</dd>
                  </div>
                  <div>
                    <dt className="font-medium">Frequency</dt>
                    <dd>{item.frequency}</dd>
                  </div>
                  <div>
                    <dt className="font-medium">Duration</dt>
                    <dd>{item.duration}</dd>
                  </div>
                </dl>
                {item.instructions && (
                  <p className="text-sm whitespace-pre-wrap">
                    {item.instructions}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  {item.medicineId
                    ? item.remaining +
                      " of " +
                      item.quantity +
                      " authorized units remaining"
                    : "A signed amendment with a catalog product and quantity is required for stock dispensing."}
                </p>
                {item.medicineId &&
                  (!!item.remaining || open === item.medicineId) && (
                    <>
                      <SecondaryButton
                        className="w-fit"
                        aria-expanded={open === item.medicineId}
                        onClick={() =>
                          setOpen(
                            open === item.medicineId
                              ? ""
                              : (item.medicineId ?? ""),
                          )
                        }
                      >
                        {open === item.medicineId
                          ? "Close batch selection"
                          : "Choose dispensing batch"}
                      </SecondaryButton>
                      {open === item.medicineId && (
                        <DispenseForm
                          key={result.data.id + item.medicineId}
                          access={access}
                          medicineId={item.medicineId}
                          prescriptionId={result.data.id}
                          remaining={item.remaining ?? 0}
                        />
                      )}
                    </>
                  )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
