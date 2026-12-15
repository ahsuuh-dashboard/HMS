import { z } from "zod";

const textField = z.string().trim().min(1, "Enter a value.").max(120);
export function hospitalDemoRecordSchema(
  type?: "email" | "date" | "datetime-local",
) {
  const value =
    type === "email"
      ? textField.pipe(z.email("Enter a valid work email."))
      : type === "date"
        ? textField.pipe(z.iso.date("Choose a valid date."))
        : type === "datetime-local"
          ? textField.pipe(
              z.iso.datetime({
                local: true,
                precision: -1,
                error: "Choose a valid date and time.",
              }),
            )
          : textField;

  return z.object({ name: textField, area: textField, value });
}

export const hospitalDemoSettingsSchema = z.object({
  name: textField,
  email: z.string().trim().pipe(z.email("Enter a valid contact email.")),
  timeZone: z.enum(["Asia/Karachi", "Asia/Dubai", "UTC", "Europe/London"]),
});

export type HospitalDemoDraft = z.infer<
  ReturnType<typeof hospitalDemoRecordSchema>
>;
export type HospitalDemoSettings = z.infer<typeof hospitalDemoSettingsSchema>;
