import { zodResolver } from "@hookform/resolvers/zod";
import {
  hospitalDraftSchema,
  platformSettingsSchema,
  timeZones,
  type HospitalDraft,
  type PlatformSettings,
} from "@medaxis/validation";
import {
  useForm,
  type FieldErrors,
  type UseFormRegister,
} from "react-hook-form";
import { useNavigate } from "react-router";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass, FormField, SelectField } from "@/components/ui/fields";
import {
  hospitalDirectoryPath,
  hospitalPath,
  LinkButton,
  Panel,
  PlatformPageHeader,
} from "./common";
import { plans } from "./demo-data";
import { usePlatformDemo } from "./platform-demo";

function HospitalField({
  name,
  label,
  register,
  errors,
  type = "text",
  hint,
}: {
  name: Exclude<keyof HospitalDraft, "planId">;
  label: string;
  register: UseFormRegister<HospitalDraft>;
  errors: FieldErrors<HospitalDraft>;
  type?: "text" | "email" | "tel";
  hint?: string;
}) {
  return (
    <FormField label={label} required hint={hint} error={errors[name]?.message}>
      {(attributes) => (
        <input
          {...register(name)}
          {...attributes}
          type={type}
          className={fieldClass}
        />
      )}
    </FormField>
  );
}

export function CreateHospital() {
  const navigate = useNavigate();
  const { registerHospital } = usePlatformDemo();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<HospitalDraft>({
    resolver: zodResolver(hospitalDraftSchema),
    defaultValues: { planId: "essential" },
  });
  const fieldProps = { register, errors };

  return (
    <>
      <PlatformPageHeader
        title="Create hospital"
        description="Add a synthetic hospital and specify its initial administrator."
        parent={{ label: "Hospitals", to: hospitalDirectoryPath }}
      />
      <form
        className="grid max-w-4xl gap-5"
        noValidate
        onSubmit={(event) =>
          void handleSubmit((values) => {
            const id = registerHospital(values);
            if (!id) {
              setError(
                "code",
                {
                  type: "duplicate",
                  message: "This hospital code is already used in the demo.",
                },
                { shouldFocus: true },
              );
              return;
            }
            void navigate(hospitalPath(id));
          })(event)
        }
      >
        <Panel title="Hospital profile">
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <HospitalField {...fieldProps} name="name" label="Hospital name" />
            <HospitalField
              {...fieldProps}
              name="code"
              label="Hospital code"
              hint="2–20 letters, numbers, or hyphens."
            />
            <HospitalField
              {...fieldProps}
              name="address"
              label="Street address"
            />
            <HospitalField {...fieldProps} name="city" label="City" />
          </div>
        </Panel>
        <Panel title="Primary contact">
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <HospitalField
              {...fieldProps}
              name="contactName"
              label="Contact person"
            />
            <HospitalField
              {...fieldProps}
              name="email"
              label="Hospital email"
              type="email"
            />
            <HospitalField
              {...fieldProps}
              name="phone"
              label="Phone"
              type="tel"
            />
            <SelectField
              {...register("planId")}
              label="Subscription plan"
              required
              error={errors.planId?.message}
              options={Object.entries(plans).map(([value, plan]) => ({
                value,
                label: plan.name,
              }))}
            />
          </div>
        </Panel>
        <Panel
          title="Initial administrator"
          subtitle="Administrator details are stored with the sample record for this session."
        >
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <HospitalField
              {...fieldProps}
              name="adminName"
              label="Administrator name"
            />
            <HospitalField
              {...fieldProps}
              name="adminEmail"
              label="Administrator email"
              type="email"
            />
          </div>
        </Panel>
        <div className="flex flex-wrap gap-2">
          <PrimaryButton type="submit" loading={isSubmitting}>
            Add demo hospital
          </PrimaryButton>
          <LinkButton to={hospitalDirectoryPath} secondary>
            Cancel
          </LinkButton>
        </div>
      </form>
    </>
  );
}

export function PlatformSettingsPage() {
  const { settings, updateSettings } = usePlatformDemo();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<PlatformSettings>({
    resolver: zodResolver(platformSettingsSchema),
    defaultValues: settings,
  });
  return (
    <>
      <PlatformPageHeader
        title="Platform settings"
        description="Edit the sample platform profile and audit display preferences."
      />
      <Panel
        title="General settings"
        subtitle="Changes apply to this demo session."
      >
        <form
          noValidate
          className="grid max-w-2xl gap-4 px-5 pb-5"
          onSubmit={(event) =>
            void handleSubmit((values) => {
              updateSettings(values);
              reset(values);
            })(event)
          }
        >
          <FormField
            label="Platform name"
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
            label="Support email"
            required
            error={errors.supportEmail?.message}
          >
            {(attributes) => (
              <input
                {...register("supportEmail")}
                {...attributes}
                type="email"
                className={fieldClass}
              />
            )}
          </FormField>
          <SelectField
            {...register("timeZone")}
            label="Display time zone"
            required
            error={errors.timeZone?.message}
            options={timeZones.map((value) => ({ value, label: value }))}
          />
          <div className="flex flex-wrap gap-2">
            <PrimaryButton type="submit" disabled={!isDirty}>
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
