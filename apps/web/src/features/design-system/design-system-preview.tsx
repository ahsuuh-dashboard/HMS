import {
  FlaskConical,
  Layers3,
  ListFilter,
  PanelsTopLeft,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  AppHeader,
  AppSidebar,
  Breadcrumbs,
  PageHeader,
} from "@/components/layout/app-layout";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/feedback";
import {
  DatePicker,
  fieldClass,
  FormField,
  SelectField,
} from "@/components/ui/fields";
import {
  ConfirmationDialog,
  ToastNotifications,
  type ToastMessage,
} from "@/components/ui/overlays";
import { PreviewDirectory } from "./preview-directory";

const links = [
  { label: "Overview", href: "#overview", icon: PanelsTopLeft },
  { label: "Tables and filters", href: "#tables", icon: ListFilter },
  { label: "Form controls", href: "#forms", icon: SlidersHorizontal },
  { label: "Feedback states", href: "#feedback", icon: Layers3 },
];
const locationOptions = [
  { value: "outpatient", label: "Outpatient" },
  { value: "inpatient", label: "Inpatient" },
  { value: "diagnostics", label: "Diagnostics" },
];

function FormPreview({
  notify,
}: {
  notify: (title: string, description: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const nameField = useRef<HTMLInputElement>(null);

  return (
    <section
      id="forms"
      aria-labelledby="forms-heading"
      className="min-w-0 scroll-mt-5 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm"
    >
      <h2 id="forms-heading" className="text-base font-semibold">
        Form controls
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Try the fields and run a validation check.
      </p>
      <form
        className="mt-5 grid gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) {
            setError("Enter a department name.");
            nameField.current?.focus();
            return;
          }
          setError(undefined);
          notify("Validation passed", "The sample form was checked locally.");
        }}
      >
        <FormField label="Department name" required error={error}>
          {(attributes) => (
            <input
              {...attributes}
              ref={nameField}
              className={fieldClass}
              placeholder="e.g. General medicine"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(undefined);
              }}
            />
          )}
        </FormField>
        <SelectField
          label="Care setting"
          name="careSetting"
          options={locationOptions}
          defaultValue="outpatient"
        />
        <DatePicker label="Effective date" name="effectiveDate" />
        <div className="mt-1 flex flex-wrap gap-2">
          <PrimaryButton type="submit">Validate form</PrimaryButton>
          <SecondaryButton
            type="reset"
            onClick={() => {
              setName("");
              setError(undefined);
            }}
          >
            Reset
          </SecondaryButton>
        </div>
      </form>
    </section>
  );
}

const feedbackStates = ["Empty", "Loading", "Error"] as const;

function FeedbackPreview({
  notify,
}: {
  notify: (title: string, description: string) => void;
}) {
  const [state, setState] = useState<(typeof feedbackStates)[number]>("Empty");
  return (
    <section
      id="feedback"
      aria-labelledby="feedback-heading"
      className="scroll-mt-5 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm"
    >
      <h2 id="feedback-heading" className="text-base font-semibold">
        Feedback states
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="min-w-0 rounded-[var(--radius)] border border-border">
          <div
            className="flex flex-wrap gap-2 border-b border-border p-3"
            role="group"
            aria-label="Preview state"
          >
            {feedbackStates.map((option) => (
              <SecondaryButton
                key={option}
                onClick={() => setState(option)}
                aria-pressed={state === option}
                className="min-h-9 px-3 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
              >
                {option}
              </SecondaryButton>
            ))}
          </div>
          {state === "Empty" && (
            <EmptyState
              title="No records to display"
              description="Records will appear here when available."
            />
          )}
          {state === "Loading" && (
            <LoadingSkeleton label="Loading sample records" />
          )}
          {state === "Error" && (
            <ErrorState
              title="Records could not be loaded"
              description="Retry to return to the empty-state preview."
              action={
                <SecondaryButton onClick={() => setState("Empty")}>
                  Retry
                </SecondaryButton>
              }
            />
          )}
        </div>
        <div className="rounded-[var(--radius)] border border-border p-4">
          <h3 className="text-sm font-semibold">Actions and notifications</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <ConfirmationDialog
              title="Confirm preview action?"
              description="This action only shows a sample notification."
              confirmLabel="Confirm"
              onConfirm={() =>
                notify(
                  "Preview action confirmed",
                  "No hospital records were edited.",
                )
              }
              trigger={<PrimaryButton>Open confirmation</PrimaryButton>}
            />
            <SecondaryButton
              onClick={() =>
                notify(
                  "Sample notification",
                  "Use the close button to dismiss this message.",
                )
              }
            >
              Show notification
            </SecondaryButton>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <SecondaryButton disabled>Disabled action</SecondaryButton>
            <PrimaryButton loading>Loading action</PrimaryButton>
          </div>
        </div>
      </div>
    </section>
  );
}

export function DesignSystemPreview() {
  const [activeHref, setActiveHref] = useState(
    () => window.location.hash || "#overview",
  );
  const [messages, setMessages] = useState<ToastMessage[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    function syncHash() {
      setActiveHref(window.location.hash || "#overview");
    }
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  function notify(title: string, description: string) {
    const id = ++nextId.current;
    setMessages((current) => [
      ...current.slice(-2),
      { id, title, description },
    ]);
  }

  return (
    <ToastNotifications
      messages={messages}
      dismiss={(id) =>
        setMessages((current) => current.filter((message) => message.id !== id))
      }
    >
      <div className="grid min-h-screen lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <a
          href="#overview"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-md focus:bg-card focus:p-3 focus:outline-2 focus:outline-ring"
        >
          Skip to main content
        </a>
        <AppSidebar
          links={links}
          activeHref={activeHref}
          onNavigate={setActiveHref}
          className="hidden lg:block"
        />
        <div className="min-w-0">
          <AppHeader
            title="Component library"
            links={links}
            activeHref={activeHref}
            onNavigate={setActiveHref}
          >
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#bde4d6] bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
              <FlaskConical aria-hidden="true" className="size-3.5" /> Synthetic
              data
            </span>
          </AppHeader>
          <main
            id="overview"
            tabIndex={-1}
            className="mx-auto grid max-w-[1440px] gap-5 px-4 py-6 sm:px-6 xl:px-8"
          >
            <div className="grid gap-3">
              <Breadcrumbs
                items={[{ label: "Home", to: "/" }, { label: "Design system" }]}
              />
              <PageHeader
                title="Design system preview"
                description="Try shared components for hospital and platform workspaces."
              />
            </div>
            <div className="grid items-start gap-5 min-[1200px]:grid-cols-[minmax(0,1fr)_20rem]">
              <PreviewDirectory />
              <FormPreview notify={notify} />
            </div>
            <FeedbackPreview notify={notify} />
          </main>
        </div>
      </div>
    </ToastNotifications>
  );
}
