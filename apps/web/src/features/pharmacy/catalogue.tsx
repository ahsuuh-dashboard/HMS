import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  medicineInput,
  medicineLabel,
  medicineSettings,
  receiveInput,
  supplierInput,
  type Medicine,
  type Supplier,
} from "@medaxis/validation";
import { fieldClass } from "@/components/ui/fields";
import { SecondaryButton } from "@/components/ui/buttons";
import type { PatientAccess } from "@/features/patients/patient-api";
import { useCursor } from "@/features/scheduling/shared";
import * as api from "./pharmacy-api";
import {
  Field,
  MutationForm,
  NumberInput,
  Pager,
  QueryState,
  Section,
  TextInput,
  stockText,
} from "./shared";

function MedicineForm({
  access,
  value,
}: {
  access: PatientAccess;
  value?: Medicine | undefined;
}) {
  return (
    <MutationForm
      access={access}
      label={value ? "Save medicine settings" : "Add medicine"}
      success={value ? "Medicine settings saved." : "Medicine added."}
      keepValues={!!value}
      onCommit={async (form) => {
        const common = {
          lowStock: Number(form.get("lowStock")),
          salePriceMinor: Number(form.get("salePriceMinor")),
        };
        if (value)
          await api.saveMedicine(
            access,
            medicineSettings.parse({ ...common, active: form.has("active") }),
            value.id,
          );
        else
          await api.saveMedicine(
            access,
            medicineInput.parse({
              ...common,
              code: form.get("code"),
              genericName: form.get("genericName"),
              brandName: form.get("brandName"),
              strength: form.get("strength"),
              unit: form.get("unit"),
              prescriptionRequired: form.has("prescriptionRequired"),
            }),
          );
      }}
    >
      {!value && (
        <>
          <TextInput name="code" label="Medicine code" max={48} />
          <TextInput name="genericName" label="Generic name" />
          <TextInput name="brandName" label="Brand name" required={false} />
          <TextInput name="strength" label="Strength" max={64} />
          <TextInput name="unit" label="Stock unit" max={32} />
          <Field label="Requires a prescription">
            <input
              name="prescriptionRequired"
              type="checkbox"
              className="size-4"
              defaultChecked
            />
          </Field>
        </>
      )}
      <NumberInput
        name="lowStock"
        label="Low-stock threshold"
        min={0}
        value={value?.lowStock ?? 0}
      />
      <NumberInput
        name="salePriceMinor"
        label={
          value
            ? "Sale price in minor units (" + value.priceCurrency + ")"
            : "Sale price in hospital currency minor units"
        }
        min={0}
        max={100_000_000}
        value={value?.salePriceMinor ?? 0}
      />
      {value && (
        <Field label="Active">
          <input
            name="active"
            type="checkbox"
            className="size-4"
            defaultChecked={value.active}
          />
        </Field>
      )}
    </MutationForm>
  );
}
export function Catalogue({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const [edit, setEdit] = useState("");
  const canManage = access.permissions.includes("inventory.manage");
  const result = useQuery({
    queryKey: [...api.pharmacyKey(access), "medicines", cursor.after],
    queryFn: ({ signal }) => api.medicines(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      {canManage && (
        <Section title="Add a medicine">
          <MedicineForm access={access} />
        </Section>
      )}
      <Section title="Medicine catalog">
        <QueryState
          pending={result.isPending}
          error={result.error}
          empty={result.data?.items.length === 0}
          retry={() => void result.refetch()}
        />
        <ul className="divide-y divide-border">
          {result.data?.items.map((item) => (
            <li className="grid gap-2 py-3" key={item.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <h3 className="font-medium">{medicineLabel(item)}</h3>
                  <p className="text-sm text-muted-foreground">
                    {item.code} · {item.active ? "Active" : "Retired"} ·{" "}
                    {item.prescriptionRequired
                      ? "Prescription required"
                      : "Direct sale permitted"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Price {item.salePriceMinor} minor units (
                    {item.priceCurrency}) · Low-stock threshold {item.lowStock}
                  </p>
                </div>
                {canManage && (
                  <SecondaryButton
                    aria-expanded={edit === item.id}
                    onClick={() => setEdit(edit === item.id ? "" : item.id)}
                  >
                    {edit === item.id ? "Close settings" : "Edit settings"}
                  </SecondaryButton>
                )}
              </div>
              {edit === item.id && (
                <MedicineForm access={access} value={item} />
              )}
            </li>
          ))}
        </ul>
        <Pager cursor={cursor} next={result.data?.nextCursor} />
      </Section>
    </>
  );
}
function SupplierForm({
  access,
  value,
}: {
  access: PatientAccess;
  value?: Supplier | undefined;
}) {
  return (
    <MutationForm
      access={access}
      label={value ? "Save supplier" : "Add supplier"}
      success={value ? "Supplier updated." : "Supplier added."}
      keepValues={!!value}
      onCommit={(form) => {
        const data = supplierInput.parse({
          code: value?.code ?? form.get("code"),
          name: form.get("name"),
          contact: form.get("contact"),
        });
        return api.saveSupplier(
          access,
          value ? { ...data, active: form.has("active") } : data,
          value?.id,
        );
      }}
    >
      {!value && <TextInput name="code" label="Supplier code" max={48} />}
      <TextInput
        name="name"
        label="Supplier name"
        max={160}
        value={value?.name}
      />
      <TextInput
        name="contact"
        label="Supplier contact"
        max={200}
        required={false}
        value={value?.contact}
      />
      {value && (
        <Field label="Active">
          <input
            name="active"
            className="size-4"
            type="checkbox"
            defaultChecked={value.active}
          />
        </Field>
      )}
    </MutationForm>
  );
}
export function SupplierDirectory({ access }: { access: PatientAccess }) {
  const cursor = useCursor();
  const [edit, setEdit] = useState("");
  const result = useQuery({
    queryKey: [...api.pharmacyKey(access), "suppliers", cursor.after],
    queryFn: ({ signal }) => api.suppliers(access, cursor.after, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <>
      <Section title="Add a supplier">
        <SupplierForm access={access} />
      </Section>
      <Section title="Supplier directory">
        <QueryState
          pending={result.isPending}
          error={result.error}
          empty={result.data?.items.length === 0}
          retry={() => void result.refetch()}
        />
        <ul className="divide-y divide-border">
          {result.data?.items.map((item) => (
            <li key={item.id} className="grid gap-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <h3 className="font-medium">{item.name}</h3>
                  <p className="text-sm text-muted-foreground">
                    {item.code} · {item.active ? "Active" : "Retired"}
                  </p>
                  {item.contact && (
                    <p className="text-sm text-muted-foreground">
                      {item.contact}
                    </p>
                  )}
                </div>
                <SecondaryButton
                  aria-expanded={edit === item.id}
                  onClick={() => setEdit(edit === item.id ? "" : item.id)}
                >
                  {edit === item.id ? "Close supplier" : "Edit supplier"}
                </SecondaryButton>
              </div>
              {edit === item.id && (
                <SupplierForm access={access} value={item} />
              )}
            </li>
          ))}
        </ul>
        <Pager cursor={cursor} next={result.data?.nextCursor} />
      </Section>
    </>
  );
}
export function Purchase({ access }: { access: PatientAccess }) {
  const mp = useCursor(),
    sp = useCursor();
  const meds = useQuery({
    queryKey: [...api.pharmacyKey(access), "medicines", mp.after],
    queryFn: ({ signal }) => api.medicines(access, mp.after, signal),
    gcTime: 0,
    retry: false,
  });
  const suppliers = useQuery({
    queryKey: [...api.pharmacyKey(access), "suppliers", sp.after],
    queryFn: ({ signal }) => api.suppliers(access, sp.after, signal),
    gcTime: 0,
    retry: false,
  });
  const eligibleMeds = meds.data?.items.filter((item) => item.active) ?? [];
  const eligibleSuppliers =
    suppliers.data?.items.filter((item) => item.active) ?? [];
  return (
    <Section title="Receive a purchase">
      <MutationForm
        access={access}
        label="Post purchase"
        success="Purchase posted to the stock ledger."
        disabled={!eligibleMeds.length || !eligibleSuppliers.length}
        onCommit={(form, key) =>
          api.post(
            access,
            "purchases",
            receiveInput.parse({
              key,
              medicineId: stockText(form, "medicineId"),
              supplierId: stockText(form, "supplierId"),
              lot: stockText(form, "lot"),
              expiry: stockText(form, "expiry"),
              purchaseReference: stockText(form, "purchaseReference"),
              quantity: Number(form.get("quantity")),
              unitCostMinor: Number(form.get("unitCostMinor")),
            }),
          )
        }
      >
        <div className="grid gap-2">
          <Field label="Active medicine">
            <select
              name="medicineId"
              required
              className={fieldClass}
              key={mp.after}
            >
              <option value="">Choose medicine</option>
              {eligibleMeds.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {medicineLabel(item)}
                </option>
              ))}
            </select>
          </Field>
          <QueryState
            pending={meds.isPending}
            error={meds.error}
            empty={meds.isSuccess && !eligibleMeds.length}
            retry={() => void meds.refetch()}
          />
          <Pager cursor={mp} next={meds.data?.nextCursor} />
        </div>
        <div className="grid gap-2">
          <Field label="Active supplier">
            <select
              name="supplierId"
              required
              className={fieldClass}
              key={sp.after}
            >
              <option value="">Choose supplier</option>
              {eligibleSuppliers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code})
                </option>
              ))}
            </select>
          </Field>
          <QueryState
            pending={suppliers.isPending}
            error={suppliers.error}
            empty={suppliers.isSuccess && !eligibleSuppliers.length}
            retry={() => void suppliers.refetch()}
          />
          <Pager cursor={sp} next={suppliers.data?.nextCursor} />
        </div>
        <TextInput name="lot" label="Batch number" max={48} />
        <Field label="Expiry date">
          <input name="expiry" type="date" required className={fieldClass} />
        </Field>
        <TextInput name="purchaseReference" label="Purchase reference" />
        <NumberInput name="quantity" label="Received stock units" />
        <NumberInput
          name="unitCostMinor"
          label="Cost per stock unit in currency minor units"
          min={0}
          max={100_000_000}
        />
      </MutationForm>
    </Section>
  );
}
