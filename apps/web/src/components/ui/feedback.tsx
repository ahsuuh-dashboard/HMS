import { CircleAlert, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const tones = {
  success: "border-[#bde4d6] bg-[#e8f6ef] text-[#125a42]",
  warning: "border-[#f3dbad] bg-[#fff6e4] text-[#78480b]",
  neutral: "border-border bg-muted text-muted-foreground",
  danger: "border-[#f2c5c0] bg-[#fcecea] text-[#8f2118]",
};

export function StatusBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs leading-5 font-semibold",
        tones[tone],
      )}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-current"
      />
      {children}
    </span>
  );
}

function State({
  title,
  description,
  action,
  error = false,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  error?: boolean;
}) {
  const Icon = error ? CircleAlert : Inbox;
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <Icon
        aria-hidden="true"
        className={cn(
          "mb-3 size-6",
          error ? "text-destructive" : "text-muted-foreground",
        )}
      />
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-sm leading-5 text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function EmptyState(props: Omit<Parameters<typeof State>[0], "error">) {
  return <State {...props} />;
}

export function ErrorState(props: Omit<Parameters<typeof State>[0], "error">) {
  return <State {...props} error />;
}

export function LoadingSkeleton({
  rows = 3,
  label = "Loading",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="grid gap-3 p-5" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="h-8 rounded-md bg-muted motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
