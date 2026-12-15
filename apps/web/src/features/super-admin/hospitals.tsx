import { ArrowUpRight, Building2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { SecondaryButton } from "@/components/ui/buttons";
import { DataTable, Pagination } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { FilterDropdown, SearchInput } from "@/components/ui/fields";
import { ConfirmationDialog } from "@/components/ui/overlays";
import {
  createHospitalPath,
  hospitalDirectoryPath,
  hospitalPath,
  HospitalStatus,
  LinkButton,
  linkFocus,
  Panel,
  PlatformPageHeader,
} from "./common";
import { formatDate, plans, type Hospital } from "./demo-data";
import { usePlatformDemo } from "./platform-demo";

const statusOptions = [
  { value: "", label: "All statuses" },
  { value: "Active", label: "Active" },
  { value: "Suspended", label: "Suspended" },
];
const planOptions = [
  { value: "", label: "All plans" },
  ...Object.entries(plans).map(([value, plan]) => ({
    value,
    label: plan.name,
  })),
];

function StatusAction({ hospital }: { hospital: Hospital }) {
  const { setHospitalStatus } = usePlatformDemo();
  const status = hospital.status === "Active" ? "Suspended" : "Active";
  const verb = status === "Active" ? "Activate" : "Suspend";
  return (
    <ConfirmationDialog
      title={verb + " " + hospital.name + "?"}
      description="This changes the status of the sample record for this session."
      confirmLabel={verb + " demo hospital"}
      onConfirm={() => setHospitalStatus(hospital.id, status)}
      trigger={
        <SecondaryButton
          className="min-h-9 px-3"
          aria-label={verb + " " + hospital.name}
        >
          {verb}
        </SecondaryButton>
      }
    />
  );
}

const identityColumn: ColumnDef<Hospital> = {
  accessorKey: "name",
  header: "Hospital",
  cell: ({ row }) => (
    <div className="flex items-center gap-2.5">
      <span className="hidden size-8 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground sm:grid">
        <Building2 aria-hidden="true" className="size-4" />
      </span>
      <div>
        <Link
          to={hospitalPath(row.original.id)}
          className={
            linkFocus +
            " leading-5 font-semibold text-foreground hover:text-primary"
          }
        >
          {row.original.name}
        </Link>
        <p className="text-xs text-muted-foreground">{row.original.code}</p>
      </div>
    </div>
  ),
};
const statusColumn: ColumnDef<Hospital> = {
  accessorKey: "status",
  header: "Status",
  cell: ({ row }) => <HospitalStatus value={row.original.status} />,
};
const planColumn: ColumnDef<Hospital> = {
  accessorKey: "planId",
  header: "Plan",
  cell: ({ row }) => plans[row.original.planId].name,
};
const registrationColumn: ColumnDef<Hospital> = {
  accessorKey: "registeredAt",
  header: "Registered",
  cell: ({ row }) => formatDate(row.original.registeredAt),
};
const directoryColumns: ColumnDef<Hospital>[] = [
  identityColumn,
  { accessorKey: "city", header: "City" },
  planColumn,
  statusColumn,
  registrationColumn,
  {
    id: "actions",
    header: () => <span className="sr-only">Status action</span>,
    cell: ({ row }) => <StatusAction hospital={row.original} />,
  },
];
const recentColumns: ColumnDef<Hospital>[] = [
  identityColumn,
  planColumn,
  statusColumn,
  registrationColumn,
  {
    id: "details",
    header: () => <span className="sr-only">Details</span>,
    cell: ({ row }) => (
      <Link
        to={hospitalPath(row.original.id)}
        aria-label={"View " + row.original.name}
        className={
          linkFocus +
          " inline-flex size-9 items-center justify-center border border-border hover:bg-muted"
        }
      >
        <ArrowUpRight aria-hidden="true" className="size-4" />
      </Link>
    ),
  },
];

export function HospitalDirectory() {
  const { hospitals } = usePlatformDemo();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [params, setParams] = useSearchParams();
  const plan =
    planOptions.find(({ value }) => value === params.get("plan"))?.value ?? "";
  function setPlan(value: string) {
    setParams(value ? { plan: value } : {}, { replace: true });
  }
  const data = useMemo(() => {
    const query = search.trim().toLowerCase();
    return hospitals.filter(
      (hospital) =>
        (!status || hospital.status === status) &&
        (!plan || hospital.planId === plan) &&
        [hospital.name, hospital.code, hospital.city].some((value) =>
          value.toLowerCase().includes(query),
        ),
    );
  }, [hospitals, search, status, plan]);
  const table = useReactTable({
    data,
    columns: directoryColumns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageIndex: 0, pageSize: 8 },
      sorting: [{ id: "registeredAt", desc: true }],
    },
    enableMultiSort: false,
  });
  const { pageIndex, pageSize } = table.getState().pagination;
  const clear = () => {
    setSearch("");
    setStatus("");
    setPlan("");
  };

  return (
    <>
      <PlatformPageHeader
        title="Hospitals"
        description="Find registered hospitals, review their subscription plans, and manage sample status changes."
        actions={
          <LinkButton to={createHospitalPath}>
            <Plus aria-hidden="true" className="size-4" /> Create hospital
          </LinkButton>
        }
      />
      <Panel
        title="Hospital directory"
        subtitle={hospitals.length + " registered hospitals"}
        actions={
          (search || status || plan) && (
            <SecondaryButton onClick={clear}>Clear filters</SecondaryButton>
          )
        }
      >
        <div className="grid gap-2 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-5">
          <SearchInput
            label="Search hospitals"
            placeholder="Search name, code, or city"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <FilterDropdown
            label="Hospital status"
            options={statusOptions}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          />
          <FilterDropdown
            label="Subscription plan"
            options={planOptions}
            value={plan}
            onChange={(event) => setPlan(event.target.value)}
          />
        </div>
        {data.length > 0 ? (
          <DataTable
            table={table}
            caption="Hospital directory"
            secondaryColumns={["city", "planId", "registeredAt"]}
          />
        ) : (
          <EmptyState
            title="No matching hospitals"
            description="Change or clear the filters to view more hospitals."
          />
        )}
        <Pagination
          pageIndex={pageIndex}
          pageSize={pageSize}
          total={data.length}
          onPageChange={(index) => table.setPageIndex(index)}
        />
      </Panel>
    </>
  );
}

export function RecentHospitals({ hospitals }: { hospitals: Hospital[] }) {
  const table = useReactTable({
    data: hospitals,
    columns: recentColumns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    enableSorting: false,
  });
  return (
    <Panel
      title="Recently registered hospitals"
      actions={
        <Link
          to={hospitalDirectoryPath}
          className={linkFocus + " text-sm font-semibold"}
        >
          View directory
        </Link>
      }
    >
      <DataTable
        table={table}
        caption="Recently registered hospitals"
        secondaryColumns={["planId", "registeredAt"]}
      />
    </Panel>
  );
}

function DetailList({ items }: { items: readonly [string, string][] }) {
  return (
    <dl className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-sm font-semibold [overflow-wrap:anywhere]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HospitalDetails() {
  const { id } = useParams();
  const { hospitals, settings } = usePlatformDemo();
  const hospital = hospitals.find((row) => row.id === id);
  if (!hospital) {
    return (
      <>
        <PlatformPageHeader
          title="Hospital unavailable"
          description="This address does not match a hospital in the current demo."
          parent={{ label: "Hospitals", to: hospitalDirectoryPath }}
        />
        <Panel title="Hospital details">
          <EmptyState
            title="No record found"
            description="Session-created hospital records reset when the page is reloaded."
            action={
              <LinkButton to={hospitalDirectoryPath} secondary>
                Back to directory
              </LinkButton>
            }
          />
        </Panel>
      </>
    );
  }
  return (
    <>
      <PlatformPageHeader
        title={hospital.name}
        description={hospital.code + " · " + hospital.city}
        parent={{ label: "Hospitals", to: hospitalDirectoryPath }}
        actions={
          <div className="flex items-center gap-3">
            <HospitalStatus value={hospital.status} />
            <StatusAction hospital={hospital} />
          </div>
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="grid gap-5">
          <Panel title="Hospital profile">
            <DetailList
              items={[
                ["Hospital code", hospital.code],
                ["City", hospital.city],
                ["Address", hospital.address],
                [
                  "Registered",
                  formatDate(hospital.registeredAt, settings.timeZone),
                ],
              ]}
            />
          </Panel>
          <Panel title="Primary contact">
            <DetailList
              items={[
                ["Contact person", hospital.contactName],
                ["Hospital email", hospital.email],
                ["Phone", hospital.phone],
              ]}
            />
          </Panel>
        </div>
        <div className="grid gap-5">
          <Panel title="Subscription and usage">
            <DetailList
              items={[
                ["Plan", plans[hospital.planId].name],
                ["Registered users", hospital.users.toLocaleString("en-US")],
                ["Patients", hospital.patients.toLocaleString("en-US")],
              ]}
            />
          </Panel>
          <Panel title="Initial administrator">
            <DetailList
              items={[
                ["Name", hospital.adminName],
                ["Email", hospital.adminEmail],
              ]}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
