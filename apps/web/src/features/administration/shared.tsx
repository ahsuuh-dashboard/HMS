import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass } from "@/components/ui/fields";
import { Field, message, stockText } from "@/features/pharmacy/shared";
import { adminHospitalSettings, timeZones } from "@medaxis/validation";
import { key, type Access } from "./admin-api";
import type { z } from "zod";

export function useAdminAction(access: Access) {
  const cache = useQueryClient();
  const lock = useRef(false);
  const [state, setState] = useState({ busy: false, failure: "", notice: "" });
  async function run(work: () => Promise<unknown>, success: string) {
    if (lock.current) return;
    lock.current = true;
    setState({ busy: true, failure: "", notice: "" });
    try {
      await work();
      await cache.invalidateQueries({ queryKey: key(access) });
      setState({ busy: false, failure: "", notice: success });
    } catch (error) {
      setState({ busy: false, failure: message(error), notice: "" });
    } finally {
      lock.current = false;
    }
  }
  return { ...state, run };
}

export function ActionFeedback({
  action,
}: {
  action: ReturnType<typeof useAdminAction>;
}) {
  return (
    <>
      {action.failure && (
        <p role="alert" className="break-words text-sm text-destructive">
          {action.failure}
        </p>
      )}
      {action.notice && (
        <p role="status" className="text-sm">
          {action.notice}
        </p>
      )}
    </>
  );
}
export function AdminForm({
  access,
  label,
  success,
  onCommit,
  children,
  reset = false,
  disabled = false,
}: {
  access: Access;
  label: string;
  success: string;
  onCommit: (input: FormData, retryKey: string) => Promise<unknown>;
  children: ReactNode;
  reset?: boolean;
  disabled?: boolean;
}) {
  const action = useAdminAction(access);
  const retry = useRef<{ input: string; key: string } | null>(null);
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        const form = event.currentTarget;
        const fields = new FormData(form);
        const input = JSON.stringify([...fields.entries()]);
        if (input !== retry.current?.input)
          retry.current = { input, key: crypto.randomUUID() };
        const retryKey = retry.current.key;
        void action.run(async () => {
          await onCommit(fields, retryKey);
          retry.current = null;
          if (reset) form.reset();
        }, success);
      }}
    >
      <fieldset
        className="grid min-w-0 gap-3 sm:grid-cols-2"
        disabled={action.busy}
      >
        {children}
      </fieldset>
      <PrimaryButton
        type="submit"
        className="w-fit"
        loading={action.busy}
        disabled={disabled}
      >
        {label}
      </PrimaryButton>
      <ActionFeedback action={action} />
    </form>
  );
}

export function Choice({
  label,
  name,
  options,
  current,
  empty,
}: {
  label: string;
  name: string;
  options: readonly { value: string; label: string }[];
  current?: string | undefined;
  empty?: string | undefined;
}) {
  return (
    <Field label={label}>
      <select
        name={name}
        className={fieldClass}
        defaultValue={current ?? ""}
        required={!empty}
      >
        {empty && <option value="">{empty}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
export const choices = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value }));
type Settings = z.infer<typeof adminHospitalSettings>;
export function SettingsForm({
  access,
  settings,
  commit,
}: {
  access: Access;
  settings: Settings;
  commit: (settings: Settings) => Promise<unknown>;
}) {
  return (
    <AdminForm
      access={access}
      label="Save hospital settings"
      success="Hospital settings saved."
      onCommit={(data) =>
        commit(
          adminHospitalSettings.parse({
            timeZone: data.get("timeZone"),
            locale: data.get("locale"),
            currency: data.get("currency"),
          }),
        )
      }
    >
      <Choice
        label="Time zone"
        name="timeZone"
        options={choices(timeZones)}
        current={settings.timeZone}
      />
      <Choice
        label="Locale"
        name="locale"
        options={choices(adminHospitalSettings.shape.locale.options)}
        current={settings.locale}
      />
      <Choice
        label="Currency"
        name="currency"
        options={choices(adminHospitalSettings.shape.currency.options)}
        current={settings.currency}
      />
    </AdminForm>
  );
}
export const field = stockText;
export { Field, SecondaryButton };
