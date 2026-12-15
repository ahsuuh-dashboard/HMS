import { zodResolver } from "@hookform/resolvers/zod";
import {
  hospitalDemoRecordSchema,
  type HospitalDemoDraft,
} from "@medaxis/validation";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { ArrowUpRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Panel } from "@/components/layout/workspace-content";
import { PrimaryButton, SecondaryButton } from "@/components/ui/buttons";
import { DataTable, Pagination } from "@/components/ui/data-table";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/feedback";
import {
  DatePicker,
  fieldClass,
  FilterDropdown,
  FormField,
  SearchInput,
  SelectField,
} from "@/components/ui/fields";
import { DetailDrawer } from "@/components/ui/overlays";
import type { HospitalModule, PreviewRecord } from "./hospital-data";
import { HospitalPageHeader, RecordStatus } from "./hospital-ui";

type FixtureState = "ready" | "loading" | "empty" | "error";

function RecordDetails({
  record,
  labels,
}: {
  record: PreviewRecord;
  labels: HospitalModule["columns"];
}) {
  const items = [
    ["Reference", record.reference],
    [labels[1], record.area],
    [labels[2], record.value],
  ];
  return (
    <DetailDrawer
      title={record.name}
      description="Synthetic hospital record"
      trigger={
        <SecondaryButton
          className="size-9 min-h-9 px-0"
          aria-label={"View " + record.name}
        >
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </SecondaryButton>
      }
    >
      <dl className="grid gap-4 p-6">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-sm font-semibold [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">Status</dt>
          <dd>
            <RecordStatus status={record.status} />
          </dd>
        </div>
      </dl>
    </DetailDrawer>
  );
}

function DraftDrawer({
  module,
  onCreate,
  appointmentChoices,
}: {
  module: HospitalModule & { add: NonNullable<HospitalModule["add"]> };
  onCreate: (values: HospitalDemoDraft) => void;
  appointmentChoices: { patients: string[]; doctors: string[] };
}) {
  const [open, setOpen] = useState(false);
  const { add, columns } = module;
  const appointment = module.key === "appointments";
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<HospitalDemoDraft>({
    resolver: zodResolver(hospitalDemoRecordSchema(add.valueType)),
    defaultValues: { name: "", area: "", value: "" },
  });

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function choices(values: string[], label: string) {
    return [
      { value: "", label: "Select " + label.toLowerCase() },
      ...values.map((value) => ({ value, label: value })),
    ];
  }

  return (
    <DetailDrawer
      title={add.title}
      description="The draft is stored in this preview session."
      open={open}
      onOpenChange={changeOpen}
      trigger={
        <PrimaryButton>
          <Plus aria-hidden="true" className="size-4" />
          {add.button}
        </PrimaryButton>
      }
    >
      <form
        noValidate
        className="grid gap-4 p-6"
        onSubmit={(event) =>
          void handleSubmit((values) => {
            onCreate(values);
            changeOpen(false);
          })(event)
        }
      >
        {appointment ? (
          <>
            <SelectField
              {...register("name")}
              label={columns[0]}
              options={choices(appointmentChoices.patients, "Patient")}
              required
              error={errors.name?.message}
            />
            <SelectField
              {...register("area")}
              label={columns[1]}
              options={choices(appointmentChoices.doctors, "Doctor")}
              required
              error={errors.area?.message}
            />
          </>
        ) : (
          <>
            <FormField label={columns[0]} required error={errors.name?.message}>
              {(attributes) => (
                <input
                  {...register("name")}
                  {...attributes}
                  className={fieldClass}
                />
              )}
            </FormField>
            <FormField label={columns[1]} required error={errors.area?.message}>
              {(attributes) => (
                <input
                  {...register("area")}
                  {...attributes}
                  className={fieldClass}
                />
              )}
            </FormField>
          </>
        )}
        {add.valueType === "date" ? (
          <DatePicker
            {...register("value")}
            label={columns[2]}
            required
            error={errors.value?.message}
          />
        ) : (
          <FormField label={columns[2]} required error={errors.value?.message}>
            {(attributes) => (
              <input
                {...register("value")}
                {...attributes}
                type={add.valueType ?? "text"}
                className={fieldClass}
              />
            )}
          </FormField>
        )}
        <div className="flex flex-wrap gap-2">
          <PrimaryButton type="submit">Add demo draft</PrimaryButton>
          <SecondaryButton onClick={() => changeOpen(false)}>
            Cancel
          </SecondaryButton>
        </div>
      </form>
    </DetailDrawer>
  );
}

export function RecordWorkspace({
  module,
  records,
  canDraft,
  onDraft,
  appointmentChoices,
}: {
  module: HospitalModule;
  records: PreviewRecord[];
  canDraft: boolean;
  onDraft: (values: HospitalDemoDraft) => void;
  appointmentChoices: { patients: string[]; doctors: string[] };
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [fixtureState, setFixtureState] = useState<FixtureState>("ready");
  const labels = module.columns;
  const columns = useMemo<ColumnDef<PreviewRecord>[]>(
    () => [
      {
        accessorKey: "name",
        header: labels[0],
        cell: ({ row }) => (
          <div>
            <p className="font-semibold [overflow-wrap:anywhere]">
              {row.original.name}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {row.original.reference}
            </p>
          </div>
        ),
      },
      { accessorKey: "area", header: labels[1] },
      {
        accessorKey: "value",
        header: labels[2],
        cell: ({ row }) => (
          <span className="text-muted-foreground [overflow-wrap:anywhere]">
            {row.original.value.replace(/^(\d{4}-\d{2}-\d{2})T(?=\d)/, "$1 ")}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <RecordStatus status={row.original.status} />,
      },
      {
        id: "detail",
        header: () => <span className="sr-only">Details</span>,
        cell: ({ row }) => (
          <RecordDetails record={row.original} labels={labels} />
        ),
      },
    ],
    [labels],
  );
  const data = useMemo(() => {
    if (fixtureState !== "ready") return [];
    const search = query.trim().toLowerCase();
    return records.filter(
      (record) =>
        (!status || record.status === status) &&
        [record.name, record.reference, record.area, record.value].some(
          (value) => value.toLowerCase().includes(search),
        ),
    );
  }, [fixtureState, query, records, status]);
  const table = useReactTable({
    data,
    columns,
    getRowId: (record) => record.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableMultiSort: false,
    initialState: { pagination: { pageIndex: 0, pageSize: 5 } },
  });
  const { pageIndex, pageSize } = table.getState().pagination;

  function restore() {
    setFixtureState("ready");
    setStatus("");
    setQuery("");
  }

  return (
    <>
      <HospitalPageHeader
        title={module.title}
        description={module.description}
        actions={
          canDraft &&
          module.add && (
            <DraftDrawer
              module={{ ...module, add: module.add }}
              appointmentChoices={appointmentChoices}
              onCreate={(values) => {
                onDraft(values);
                restore();
              }}
            />
          )
        }
      />
      <Panel
        title={module.title + " records"}
        subtitle={records.length + " sample records"}
        actions={
          <FilterDropdown
            label="Sample data state"
            className="min-w-36"
            value={fixtureState}
            options={[
              { value: "ready", label: "Sample records" },
              { value: "loading", label: "Preview loading" },
              { value: "empty", label: "Preview empty" },
              { value: "error", label: "Preview error" },
            ]}
            onChange={(event) =>
              setFixtureState(event.target.value as FixtureState)
            }
          />
        }
      >
        {fixtureState === "loading" && (
          <LoadingSkeleton label="Loading sample records" />
        )}
        {fixtureState === "error" && (
          <ErrorState
            title="Sample records unavailable"
            description="This is a preview of a recoverable loading error."
            action={
              <SecondaryButton onClick={restore}>
                Retry sample load
              </SecondaryButton>
            }
          />
        )}
        {fixtureState === "empty" && (
          <EmptyState
            title="No sample records"
            description="Restore the sample data to explore this workspace."
            action={
              <SecondaryButton onClick={restore}>
                Restore sample records
              </SecondaryButton>
            }
          />
        )}
        {fixtureState === "ready" && (
          <>
            <div className="grid gap-2 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
              <SearchInput
                label={"Search " + module.title.toLowerCase()}
                placeholder="Search names, references, or details"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <FilterDropdown
                label="Record status"
                value={status}
                options={[
                  { value: "", label: "All statuses" },
                  ...Array.from(
                    new Set(records.map((record) => record.status)),
                  ).map((value) => ({ value, label: value })),
                ]}
                onChange={(event) => setStatus(event.target.value)}
              />
            </div>
            {data.length > 0 ? (
              <DataTable
                table={table}
                caption={module.title + " records"}
                secondaryColumns={["area", "value"]}
              />
            ) : (
              <EmptyState
                title="No matching records"
                description="Try a different search or status."
                action={
                  <SecondaryButton onClick={restore}>
                    Clear filters
                  </SecondaryButton>
                }
              />
            )}
            <Pagination
              pageIndex={pageIndex}
              pageSize={pageSize}
              total={data.length}
              onPageChange={(index) => table.setPageIndex(index)}
            />
          </>
        )}
      </Panel>
    </>
  );
}
