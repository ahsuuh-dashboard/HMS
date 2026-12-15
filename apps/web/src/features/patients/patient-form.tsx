import { zodResolver } from "@hookform/resolvers/zod";
import {
  patientInput,
  type PatientInput,
  type PatientProfile,
} from "@medaxis/validation";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { PageHeader } from "@/components/layout/app-layout";
import { LinkButton, Panel } from "@/components/layout/workspace-content";
import { PrimaryButton } from "@/components/ui/buttons";
import {
  DatePicker,
  fieldClass,
  FormField,
  SelectField,
} from "@/components/ui/fields";
import { ApiError } from "@/lib/api";
import {
  createPatient,
  editPatient,
  patientKey,
  type PatientAccess,
} from "./patient-api";

const nullable = (value: unknown) =>
  typeof value === "string" ? value.trim() || null : null;
const fields = [
  { name: "phone", label: "Phone", type: "tel" },
  { name: "address", label: "Address", type: "text" },
  { name: "emergencyName", label: "Emergency contact name", type: "text" },
  { name: "emergencyPhone", label: "Emergency contact phone", type: "tel" },
] as const;
const sexes = [
  { value: "", label: "Select if recorded" },
  { value: "FEMALE", label: "Female" },
  { value: "MALE", label: "Male" },
  { value: "INTERSEX", label: "Intersex" },
  { value: "UNKNOWN", label: "Unknown" },
];

export function PatientForm({
  access,
  current: supplied,
}: {
  access: PatientAccess;
  current?: PatientProfile;
}) {
  const current = useRef(supplied).current;
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const attempt = useRef<{ payload: string; key: string }>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PatientInput>({
    resolver: zodResolver(patientInput),
    defaultValues: {
      fullName: current?.fullName ?? "",
      birthDate: current?.birthDate ?? null,
      sex: current?.sex ?? null,
      phone: current?.phone ?? null,
      address: current?.address ?? null,
      emergencyName: current?.emergencyName ?? null,
      emergencyPhone: current?.emergencyPhone ?? null,
    },
  });
  return (
    <>
      <PageHeader
        title={current ? "Edit patient" : "Register patient"}
        description="Record administrative and emergency contact information."
      />
      <Panel title="Patient information">
        <form
          noValidate
          className="grid gap-5 px-5 pb-5"
          onSubmit={(event) =>
            void handleSubmit(async (input) => {
              setError("");
              try {
                const payload = JSON.stringify(input);
                if (attempt.current?.payload !== payload)
                  attempt.current = { payload, key: crypto.randomUUID() };
                const saved = current
                  ? await editPatient(access, current, input)
                  : await createPatient(access, input, attempt.current.key);
                await cache.invalidateQueries({ queryKey: patientKey(access) });
                const destination = access.permissions.includes(
                  "patients.profile.view",
                )
                  ? "/patients/" + saved.id
                  : "/patients";
                void navigate(destination, {
                  replace: true,
                  state: {
                    patientNotice: current
                      ? "Patient details updated."
                      : "Patient registered.",
                  },
                });
              } catch (failure) {
                setError(
                  failure instanceof ApiError
                    ? failure.message
                    : "The patient record could not be saved. Try again.",
                );
              }
            })(event)
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Full name"
              required
              error={errors.fullName?.message}
            >
              {(props) => (
                <input
                  {...props}
                  {...register("fullName")}
                  maxLength={120}
                  className={fieldClass}
                  autoComplete="off"
                />
              )}
            </FormField>
            <DatePicker
              {...register("birthDate", { setValueAs: nullable })}
              label="Date of birth"
              error={errors.birthDate?.message}
              min="1900-01-01"
              max={new Date().toISOString().slice(0, 10)}
            />
            <SelectField
              {...register("sex", { setValueAs: nullable })}
              label="Sex"
              options={sexes}
              error={errors.sex?.message}
            />
            {fields.map(({ name, label, type }) => (
              <FormField key={name} label={label} error={errors[name]?.message}>
                {(props) => (
                  <input
                    {...props}
                    {...register(name, { setValueAs: nullable })}
                    type={type}
                    className={fieldClass}
                    autoComplete="off"
                  />
                )}
              </FormField>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <PrimaryButton type="submit" loading={isSubmitting}>
              {current ? "Save changes" : "Register patient"}
            </PrimaryButton>
            <LinkButton
              to={current ? "/patients/" + current.id : "/patients"}
              secondary
            >
              Cancel
            </LinkButton>
          </div>
        </form>
      </Panel>
    </>
  );
}
