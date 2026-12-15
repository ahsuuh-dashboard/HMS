import { useState } from "react";
import { SecondaryButton } from "@/components/ui/buttons";
import { ErrorState, StatusBadge } from "@/components/ui/feedback";
import { ApiError } from "@/lib/api";

export const utcDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(date)) + " UTC";
export const statusText = (status: string) =>
  status
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (s) => s.toUpperCase());
export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "The request could not be completed.";
export const today = () => new Date().toISOString().slice(0, 10);
export function State({ status }: { status: string }) {
  return (
    <StatusBadge
      tone={
        ["COMPLETED", "CONFIRMED", "ACTIVE", "CHECKED_IN"].includes(status)
          ? "success"
          : ["CANCELLED", "NO_SHOW", "SUSPENDED"].includes(status)
            ? "danger"
            : "neutral"
      }
    >
      {statusText(status)}
    </StatusBadge>
  );
}
export function Problem({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <ErrorState
      title="Scheduling information unavailable"
      description={message(error)}
      action={<SecondaryButton onClick={retry}>Retry</SecondaryButton>}
    />
  );
}
export function useCursor() {
  const [pages, set] = useState([""]);
  return {
    after: pages.at(-1) ?? "",
    page: pages.length,
    back: () => set((all) => all.slice(0, -1)),
    next: (value: string) => set((all) => [...all, value]),
    reset: () => set([""]),
  };
}
export function Pages({
  cursor,
  next,
}: {
  cursor: ReturnType<typeof useCursor>;
  next: string | null;
}) {
  return (
    <nav
      aria-label="Scheduling pagination"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm"
    >
      <span>Page {cursor.page}</span>
      <div className="flex gap-2">
        <SecondaryButton disabled={cursor.page === 1} onClick={cursor.back}>
          Previous
        </SecondaryButton>
        <SecondaryButton
          disabled={!next}
          onClick={() => {
            if (next) cursor.next(next);
          }}
        >
          Next
        </SecondaryButton>
      </div>
    </nav>
  );
}
