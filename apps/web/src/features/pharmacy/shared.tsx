import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Panel } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { EmptyState, LoadingSkeleton } from "@/components/ui/feedback";
import { fieldClass } from "@/components/ui/fields";
import type { PatientAccess } from "@/features/patients/patient-api";
import type { useCursor } from "@/features/scheduling/shared";
import { pharmacyKey } from "./pharmacy-api";

export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Panel title={title}>
      <div className="grid min-w-0 gap-4 px-4 pb-4 sm:px-5">{children}</div>
    </Panel>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
export function TextInput({
  name,
  label,
  max = 100,
  required = true,
  value,
}: {
  name: string;
  label: string;
  max?: number;
  required?: boolean;
  value?: string | undefined;
}) {
  return (
    <Field label={label}>
      <input
        name={name}
        className={fieldClass}
        maxLength={max}
        required={required}
        defaultValue={value}
      />
    </Field>
  );
}
export function NumberInput({
  name,
  label,
  min = 1,
  max = 1_000_000,
  value,
}: {
  name: string;
  label: string;
  min?: number;
  max?: number;
  value?: number | undefined;
}) {
  return (
    <Field label={label}>
      <input
        name={name}
        type="number"
        className={fieldClass}
        min={min}
        max={max}
        step={1}
        required
        defaultValue={value}
      />
    </Field>
  );
}
export function Pager({
  cursor,
  next,
}: {
  cursor: ReturnType<typeof useCursor>;
  next: string | null | undefined;
}) {
  if (cursor.page === 1 && !next) return null;
  return (
    <nav aria-label="Pharmacy results pages" className="flex flex-wrap gap-2">
      <SecondaryButton disabled={cursor.page === 1} onClick={cursor.back}>
        Previous page
      </SecondaryButton>
      <SecondaryButton
        disabled={!next}
        onClick={() => next && cursor.next(next)}
      >
        Next page
      </SecondaryButton>
    </nav>
  );
}
export function QueryState({
  pending,
  error,
  empty,
  retry,
}: {
  pending: boolean;
  error: unknown;
  empty?: boolean | undefined;
  retry: () => void;
}) {
  if (pending) return <LoadingSkeleton label="Loading pharmacy records" />;
  if (error)
    return (
      <div className="grid justify-items-start gap-2">
        <p role="alert" className="text-sm text-destructive">
          {message(error)}
        </p>
        <SecondaryButton onClick={retry}>Retry</SecondaryButton>
      </div>
    );
  return empty ? (
    <EmptyState
      title="No matching records"
      description="Records will appear here when available."
    />
  ) : null;
}
export const message = (failure: unknown) =>
  failure instanceof Error
    ? failure.message
    : "The pharmacy request could not be completed.";
export const requestKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
export const stockText = (entry: FormData, field: string) =>
  String(entry.get(field) ?? "");

export function MutationForm({
  access,
  label,
  success,
  onCommit,
  children,
  disabled,
  keepValues,
  invalidateKey,
}: {
  access: PatientAccess;
  label: string;
  success: string;
  onCommit: (form: FormData, key: string) => Promise<unknown>;
  children: ReactNode;
  disabled?: boolean | undefined;
  keepValues?: boolean | undefined;
  invalidateKey?: readonly unknown[] | undefined;
}) {
  const client = useQueryClient();
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const [state, setState] = useState({
    pending: false,
    error: "",
    message: "",
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.pending || disabled) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fingerprint = JSON.stringify([...data.entries()]);
    if (request.current?.fingerprint !== fingerprint)
      request.current = { key: requestKey(), fingerprint };
    setState({ pending: true, error: "", message: "" });
    try {
      await onCommit(data, request.current.key);
      request.current = null;
      if (!keepValues) form.reset();
      await client.invalidateQueries({
        queryKey: invalidateKey ?? pharmacyKey(access),
      });
      setState({ pending: false, error: "", message: success });
    } catch (error) {
      setState({ pending: false, error: message(error), message: "" });
    }
  }
  return (
    <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
      <fieldset
        className="grid min-w-0 gap-3 sm:grid-cols-2"
        disabled={state.pending}
      >
        {children}
      </fieldset>
      <PrimaryButton
        type="submit"
        className="w-fit"
        disabled={disabled}
        loading={state.pending}
      >
        {label}
      </PrimaryButton>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="text-sm">
          {state.message}
        </p>
      )}
    </form>
  );
}
