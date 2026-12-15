import { LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const base =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius)] px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-55";

type ButtonProps = ComponentProps<"button"> & { loading?: boolean };

function Button({
  primary,
  className,
  children,
  loading = false,
  disabled,
  type = "button",
  ...props
}: ButtonProps & { primary: boolean }) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading}
      className={cn(
        base,
        primary
          ? "bg-primary text-primary-foreground enabled:hover:bg-[#065f58]"
          : "border border-border bg-card text-foreground enabled:hover:bg-muted",
        className,
      )}
    >
      {loading && (
        <LoaderCircle
          aria-hidden="true"
          className="size-4 motion-safe:animate-spin"
        />
      )}
      {children}
    </button>
  );
}

export function PrimaryButton(props: ButtonProps) {
  return <Button {...props} primary />;
}

export function SecondaryButton(props: ButtonProps) {
  return <Button {...props} primary={false} />;
}
