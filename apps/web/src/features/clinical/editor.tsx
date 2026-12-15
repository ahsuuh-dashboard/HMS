import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  noteInput,
  prescriptionInput,
  type ClinicalNoteInput,
  type ClinicalPrescriptionInput,
} from "@medaxis/validation";
import { Panel } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { fieldClass, FormField } from "@/components/ui/fields";
import { ApiError } from "@/lib/api";
import { saveEntry, type ClinicalAccess } from "./clinical-api";
import {
  pharmacyKey,
  prescribingProducts,
} from "@/features/pharmacy/pharmacy-api";
import { Pages, useCursor } from "@/features/scheduling/shared";

export type DraftTarget =
  | { kind: "notes"; id: string; content: ClinicalNoteInput }
  | { kind: "prescriptions"; id: string; content: ClinicalPrescriptionInput };
type Medication = ClinicalPrescriptionInput["medications"][number];
const emptyMedication: Medication = {
  medication: "",
  dose: "",
  route: "",
  frequency: "",
  duration: "",
  instructions: "",
};
const labels = [
  ["medication", "Medication"],
  ["dose", "Dose"],
  ["route", "Route"],
  ["frequency", "Frequency"],
  ["duration", "Duration"],
  ["instructions", "Medication instructions"],
] as const;
function ProductLink({
  access,
  item,
  amendment,
  onChange,
}: {
  access: ClinicalAccess;
  item: Medication;
  amendment: boolean;
  onChange: (value: Medication) => void;
}) {
  const [selecting, setSelecting] = useState(false);
  const cursor = useCursor();
  const products = useQuery({
    queryKey: [...pharmacyKey(access), "prescribing", cursor.after, amendment],
    queryFn: ({ signal }) =>
      prescribingProducts(access, cursor.after, signal, amendment),
    enabled: selecting,
    gcTime: 0,
    retry: false,
  });
  return (
    <div className="grid gap-2 sm:col-span-2">
      <div className="flex flex-wrap gap-2">
        <SecondaryButton
          aria-expanded={selecting}
          onClick={() => setSelecting(!selecting)}
        >
          {selecting
            ? "Close pharmacy catalog"
            : item.pharmacy
              ? "Change pharmacy product"
              : "Choose pharmacy product"}
        </SecondaryButton>
        {item.pharmacy && (
          <SecondaryButton
            onClick={() => onChange({ ...item, pharmacy: undefined })}
          >
            Unlink product
          </SecondaryButton>
        )}
      </div>
      {selecting && (
        <>
          {products.isPending && <p role="status">Loading pharmacy catalog…</p>}
          {products.isError && (
            <div>
              <p role="alert">The pharmacy catalog could not be loaded.</p>
              <SecondaryButton onClick={() => void products.refetch()}>
                Retry
              </SecondaryButton>
            </div>
          )}
          {products.data && (
            <>
              <FormField label="Pharmacy catalog product">
                {(attrs) => (
                  <select
                    {...attrs}
                    className={fieldClass}
                    value={
                      products.data.items.some(
                        (entry) => entry.id === item.pharmacy?.medicineId,
                      )
                        ? item.pharmacy?.medicineId
                        : ""
                    }
                    onChange={(event) => {
                      const selected = products.data.items.find(
                        (entry) => entry.id === event.target.value,
                      );
                      if (selected)
                        onChange({
                          ...item,
                          medication: selected.name,
                          pharmacy: { medicineId: selected.id, quantity: 0 },
                        });
                    }}
                  >
                    <option value="">Select catalog product</option>
                    {products.data.items.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.code} · {entry.name}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
              {products.data.items.length === 0 && (
                <p>No active pharmacy products.</p>
              )}
              <Pages cursor={cursor} next={products.data.nextCursor} />
            </>
          )}
        </>
      )}
      {item.pharmacy && (
        <FormField label="Authorized stock units" required>
          {(attrs) => (
            <input
              {...attrs}
              type="number"
              min={1}
              max={1_000_000}
              step={1}
              className={fieldClass}
              value={item.pharmacy?.quantity || ""}
              onChange={(event) => {
                if (item.pharmacy)
                  onChange({
                    ...item,
                    pharmacy: {
                      ...item.pharmacy,
                      quantity: Number(event.target.value),
                    },
                  });
              }}
            />
          )}
        </FormField>
      )}
    </div>
  );
}
export function EntryEditor({
  access,
  visitId,
  kind,
  amendment,
  onSaved,
  onCancel,
}: {
  access: ClinicalAccess;
  visitId: string;
  kind: "notes" | "prescriptions";
  amendment?: DraftTarget | undefined;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const note = amendment?.kind === "notes" ? amendment.content : undefined;
  const prescription =
    amendment?.kind === "prescriptions" ? amendment.content : undefined;
  const [narrative, setNarrative] = useState(note?.narrative ?? "");
  const [diagnoses, setDiagnoses] = useState(
    note?.diagnoses
      .map((item) => item.name + (item.code ? " | " + item.code : ""))
      .join("\n") ?? "",
  );
  const [medications, setMedications] = useState(
    prescription?.medications ?? [emptyMedication],
  );
  const [instructions, setInstructions] = useState(
    prescription?.instructions ?? "",
  );
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (pending) return;
    const checked =
      kind === "notes"
        ? noteInput.safeParse({
            narrative,
            diagnoses: diagnoses
              .split("\n")
              .filter((line) => line.trim())
              .map((line) => {
                const [name, code] = line.split("|", 2);
                return {
                  name: name?.trim() ?? "",
                  ...(code?.trim() ? { code: code.trim() } : {}),
                };
              }),
          })
        : prescriptionInput.safeParse({ medications, instructions });
    if (!checked.success) {
      setError(
        "Check the required fields, field lengths, and authorized quantities. Link each pharmacy product only once.",
      );
      return;
    }
    if (amendment && !reason.trim()) {
      setError("Enter a reason for the amendment.");
      return;
    }
    setError("");
    setPending(true);
    try {
      await saveEntry(
        access,
        visitId,
        kind,
        amendment
          ? {
              predecessorId: amendment.id,
              reason: reason.trim(),
              revision: checked.data,
            }
          : checked.data,
        Boolean(amendment),
      );
      await onSaved();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "The clinical entry could not be saved.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Panel
      title={
        (amendment ? "Amend " : "New ") +
        (kind === "notes" ? "clinical note" : "prescription")
      }
    >
      <form
        className="grid gap-4 px-4 pb-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {amendment && (
          <FormField label="Reason for amendment" required>
            {(attrs) => (
              <input
                {...attrs}
                className={fieldClass}
                maxLength={800}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </FormField>
        )}
        {kind === "notes" ? (
          <>
            <FormField label="Clinical narrative" required>
              {(attrs) => (
                <textarea
                  {...attrs}
                  className={fieldClass}
                  rows={6}
                  maxLength={12000}
                  value={narrative}
                  onChange={(event) => setNarrative(event.target.value)}
                />
              )}
            </FormField>
            <FormField
              label="Diagnoses"
              hint="Enter one diagnosis per line. Add an optional code after a vertical bar."
            >
              {(attrs) => (
                <textarea
                  {...attrs}
                  className={fieldClass}
                  rows={3}
                  maxLength={4700}
                  value={diagnoses}
                  onChange={(event) => setDiagnoses(event.target.value)}
                />
              )}
            </FormField>
          </>
        ) : (
          <>
            {medications.map((item, index) => (
              <fieldset
                key={index}
                className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2"
              >
                <legend className="px-1 text-sm font-semibold">
                  Medication {index + 1}
                </legend>
                {labels.map(([field, label]) => (
                  <FormField
                    key={field}
                    label={label}
                    required={field !== "instructions"}
                  >
                    {(attrs) => (
                      <input
                        {...attrs}
                        className={fieldClass}
                        maxLength={
                          field === "instructions"
                            ? 600
                            : field === "medication"
                              ? 320
                              : 160
                        }
                        value={item[field]}
                        readOnly={field === "medication" && !!item.pharmacy}
                        onChange={(event) =>
                          setMedications((all) =>
                            all.map((row, i) =>
                              i === index
                                ? { ...row, [field]: event.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                    )}
                  </FormField>
                ))}
                <ProductLink
                  access={access}
                  item={item}
                  amendment={Boolean(amendment)}
                  onChange={(value) =>
                    setMedications((all) =>
                      all.map((row, i) => (i === index ? value : row)),
                    )
                  }
                />
                {medications.length > 1 && (
                  <SecondaryButton
                    onClick={() =>
                      setMedications((all) => all.filter((_, i) => i !== index))
                    }
                  >
                    Remove medication {index + 1}
                  </SecondaryButton>
                )}
              </fieldset>
            ))}
            <SecondaryButton
              className="w-fit"
              disabled={medications.length >= 20}
              onClick={() => setMedications((all) => [...all, emptyMedication])}
            >
              Add medication
            </SecondaryButton>
            <FormField label="Prescription instructions">
              {(attrs) => (
                <textarea
                  {...attrs}
                  className={fieldClass}
                  rows={3}
                  maxLength={1500}
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                />
              )}
            </FormField>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <PrimaryButton type="submit" loading={pending}>
            Save draft
          </PrimaryButton>
          <SecondaryButton disabled={pending} onClick={onCancel}>
            Cancel
          </SecondaryButton>
        </div>
      </form>
    </Panel>
  );
}
