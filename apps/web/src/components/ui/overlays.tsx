import { X } from "lucide-react";
import { AlertDialog, Dialog, Toast } from "radix-ui";
import type { ReactElement, ReactNode } from "react";
import { PrimaryButton, SecondaryButton } from "./buttons";

const backdrop = "fixed inset-0 z-40 bg-slate-950/45";
const titleClass = "text-xl font-semibold tracking-tight";
const descriptionClass = "mt-2 text-sm leading-6 text-muted-foreground";

export function ConfirmationDialog({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={backdrop} />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-1/2 overflow-y-auto rounded-[var(--radius)] border border-border bg-card p-6 shadow-xl">
          <AlertDialog.Title className={titleClass}>{title}</AlertDialog.Title>
          <AlertDialog.Description className={descriptionClass}>
            {description}
          </AlertDialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <SecondaryButton>Cancel</SecondaryButton>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <PrimaryButton onClick={onConfirm}>{confirmLabel}</PrimaryButton>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function DetailDrawer({
  trigger,
  title,
  description,
  children,
  side = "right",
  open,
  onOpenChange,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  children: ReactNode;
  side?: "left" | "right";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Dialog.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={backdrop} />
        <Dialog.Content
          className={
            "fixed top-0 bottom-0 z-50 w-full max-w-md overflow-y-auto bg-card shadow-xl " +
            (side === "left" ? "left-0" : "right-0")
          }
        >
          <header className="border-b border-border p-6 pr-16">
            <Dialog.Title className={titleClass}>{title}</Dialog.Title>
            <Dialog.Description className={descriptionClass}>
              {description}
            </Dialog.Description>
            <Dialog.Close asChild>
              <SecondaryButton
                aria-label="Close drawer"
                className="absolute top-5 right-5 size-10 px-0"
              >
                <X aria-hidden="true" className="size-4" />
              </SecondaryButton>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type ToastMessage = { id: number; title: string; description: string };

export function ToastNotifications({
  messages,
  dismiss,
  children,
}: {
  messages: readonly ToastMessage[];
  dismiss: (id: number) => void;
  children: ReactNode;
}) {
  return (
    <Toast.Provider duration={5000}>
      {children}
      {messages.map(({ id, title, description }) => (
        <Toast.Root
          key={id}
          onOpenChange={(open) => {
            if (!open) dismiss(id);
          }}
          className="relative rounded-[var(--radius)] border border-border bg-card p-4 pr-12 shadow-lg"
        >
          <Toast.Title className="text-sm font-semibold">{title}</Toast.Title>
          <Toast.Description className="mt-1 text-xs leading-5 text-muted-foreground">
            {description}
          </Toast.Description>
          <Toast.Close asChild>
            <SecondaryButton
              aria-label="Dismiss notification"
              className="absolute top-2 right-2 min-h-8 w-8 border-none px-0"
            >
              <X aria-hidden="true" className="size-4" />
            </SecondaryButton>
          </Toast.Close>
        </Toast.Root>
      ))}
      <Toast.Viewport className="fixed right-4 bottom-4 z-[60] m-0 flex w-[calc(100%-2rem)] max-w-sm list-none flex-col gap-2 outline-none" />
    </Toast.Provider>
  );
}
