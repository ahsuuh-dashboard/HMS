import { ChevronDown, Search } from "lucide-react";
import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "min-h-10 w-full rounded-[var(--radius)] border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground hover:border-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-invalid:border-destructive";

type FieldProps = {
  id?: string | undefined;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
};
type FieldAttributes = {
  id: string;
  required: boolean | undefined;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
};

export function FormField({
  id,
  label,
  hint,
  error,
  required,
  children,
}: FieldProps & { children: (attributes: FieldAttributes) => ReactNode }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const description = [hint && inputId + "-hint", error && inputId + "-error"]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={inputId} className="text-sm font-semibold">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-1 text-primary">
            *
          </span>
        )}
      </label>
      {children({
        id: inputId,
        required,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": description || undefined,
      })}
      {hint && (
        <p
          id={inputId + "-hint"}
          className="text-xs leading-5 text-muted-foreground"
        >
          {hint}
        </p>
      )}
      {error && (
        <p
          id={inputId + "-error"}
          className="text-xs leading-5 text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export function SearchInput({
  label,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type"> & { label: string }) {
  return (
    <label className={cn("relative block min-w-0", className)}>
      <span className="sr-only">{label}</span>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input {...props} type="search" className={cn(fieldClass, "pl-9")} />
    </label>
  );
}

type SelectControlProps = Omit<ComponentProps<"select">, "children"> & {
  options: readonly { value: string; label: string }[];
};

function SelectControl({ options, className, ...props }: SelectControlProps) {
  return (
    <div className="relative min-w-0">
      <select
        {...props}
        className={cn(fieldClass, "appearance-none pr-9", className)}
      >
        {options.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export function FilterDropdown({
  label,
  ...props
}: SelectControlProps & { label: string }) {
  return <SelectControl aria-label={label} {...props} />;
}

export function SelectField({
  label,
  hint,
  error,
  id,
  required,
  ...props
}: SelectControlProps & FieldProps) {
  return (
    <FormField
      id={id}
      label={label}
      hint={hint}
      error={error}
      required={required}
    >
      {(attributes) => <SelectControl {...props} {...attributes} />}
    </FormField>
  );
}

export function DatePicker({
  label,
  hint,
  error,
  id,
  required,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type"> & FieldProps) {
  return (
    <FormField
      id={id}
      label={label}
      hint={hint}
      error={error}
      required={required}
    >
      {(attributes) => (
        <input
          {...props}
          {...attributes}
          type="date"
          className={cn(fieldClass, "min-w-0", className)}
        />
      )}
    </FormField>
  );
}
