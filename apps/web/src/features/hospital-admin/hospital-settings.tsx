import { zodResolver } from "@hookform/resolvers/zod";
import {
  hospitalDemoSettingsSchema,
  type HospitalDemoSettings,
} from "@medaxis/validation";
import { useForm } from "react-hook-form";
import { Panel } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass, FormField, SelectField } from "@/components/ui/fields";
import { HospitalPageHeader } from "./hospital-ui";

const timeZoneOptions = [
  "Asia/Karachi",
  "Asia/Dubai",
  "UTC",
  "Europe/London",
].map((value) => ({ value, label: value }));

export function HospitalSettings({
  settings,
  onSave,
}: {
  settings: HospitalDemoSettings;
  onSave: (values: HospitalDemoSettings) => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<HospitalDemoSettings>({
    resolver: zodResolver(hospitalDemoSettingsSchema),
    defaultValues: settings,
  });
  return (
    <>
      <HospitalPageHeader
        title="Hospital settings"
        description="Review and edit the sample hospital profile for this session."
      />
      <Panel title="Hospital profile">
        <form
          className="grid max-w-xl gap-4 px-5 pb-5"
          noValidate
          onSubmit={(event) =>
            void handleSubmit((values) => {
              onSave(values);
              reset(values);
            })(event)
          }
        >
          <FormField
            label="Hospital name"
            required
            error={errors.name?.message}
          >
            {(attributes) => (
              <input
                {...register("name")}
                {...attributes}
                className={fieldClass}
              />
            )}
          </FormField>
          <FormField
            label="Contact email"
            required
            error={errors.email?.message}
          >
            {(attributes) => (
              <input
                {...register("email")}
                {...attributes}
                type="email"
                className={fieldClass}
              />
            )}
          </FormField>
          <SelectField
            {...register("timeZone")}
            label="Hospital time zone"
            required
            error={errors.timeZone?.message}
            options={timeZoneOptions}
          />
          <div className="mt-1 flex flex-wrap gap-2">
            <PrimaryButton disabled={!isDirty} type="submit">
              Apply demo settings
            </PrimaryButton>
            <SecondaryButton
              disabled={!isDirty}
              onClick={() => reset(settings)}
            >
              Reset changes
            </SecondaryButton>
          </div>
        </form>
      </Panel>
    </>
  );
}
