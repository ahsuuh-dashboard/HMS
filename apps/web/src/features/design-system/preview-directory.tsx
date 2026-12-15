import {
  type ColumnDef,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowUpRight, Building2 } from "lucide-react";
import { useMemo, useState } from "react";
import { SecondaryButton } from "@/components/ui/buttons";
import { DataTable, Pagination } from "@/components/ui/data-table";
import { EmptyState, StatusBadge } from "@/components/ui/feedback";
import { FilterDropdown, SearchInput } from "@/components/ui/fields";
import { DetailDrawer } from "@/components/ui/overlays";

type HospitalStatus = "Active" | "Invited" | "Suspended";
type Hospital = {
  name: string;
  code: string;
  location: string;
  status: HospitalStatus;
};

const hospitals: Hospital[] = [
  {
    name: "Cedar Valley Hospital",
    code: "CVH-01",
    location: "Cedar Valley",
    status: "Active",
  },
  {
    name: "Harborview Medical Centre",
    code: "HMC-02",
    location: "West Harbor",
    status: "Active",
  },
  {
    name: "Meadowbrook Clinic",
    code: "MBC-03",
    location: "Meadowbrook",
    status: "Invited",
  },
  {
    name: "Northgate Community Hospital",
    code: "NCH-04",
    location: "Northgate",
    status: "Active",
  },
  {
    name: "Riverside Care Centre",
    code: "RCC-05",
    location: "Riverside",
    status: "Suspended",
  },
  {
    name: "Elmwood General Hospital",
    code: "EGH-06",
    location: "Elmwood",
    status: "Active",
  },
  {
    name: "Pinecrest Medical Centre",
    code: "PMC-07",
    location: "Pinecrest",
    status: "Invited",
  },
  {
    name: "Willow Park Clinic",
    code: "WPC-08",
    location: "Willow Park",
    status: "Active",
  },
];

const statusOptions = [
  { label: "All statuses", value: "" },
  { label: "Active", value: "Active" },
  { label: "Invited", value: "Invited" },
  { label: "Suspended", value: "Suspended" },
];
const statusTones = {
  Active: "success",
  Invited: "warning",
  Suspended: "danger",
} as const;

const columns: ColumnDef<Hospital>[] = [
  {
    accessorKey: "name",
    header: "Hospital",
    cell: ({ row }) => (
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground">
          <Building2 aria-hidden="true" className="size-4" />
        </span>
        <div>
          <p className="leading-5 font-semibold">{row.original.name}</p>
          <p className="text-xs leading-5 text-muted-foreground">
            {row.original.code}
          </p>
        </div>
      </div>
    ),
  },
  { accessorKey: "location", header: "Location" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge tone={statusTones[row.original.status]}>
        {row.original.status}
      </StatusBadge>
    ),
  },
  {
    id: "details",
    header: () => <span className="sr-only">Details</span>,
    cell: ({ row }) => {
      const hospital = row.original;
      return (
        <DetailDrawer
          title={hospital.name}
          description="Sample hospital details"
          trigger={
            <SecondaryButton
              aria-label={"View " + hospital.name}
              className="size-9 min-h-9 px-0"
            >
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </SecondaryButton>
          }
        >
          <dl className="grid gap-5 p-6 text-sm">
            <div>
              <dt className="text-muted-foreground">Hospital code</dt>
              <dd className="mt-1 font-semibold">{hospital.code}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Location</dt>
              <dd className="mt-1 font-semibold">{hospital.location}</dd>
            </div>
            <div>
              <dt className="mb-1 text-muted-foreground">Status</dt>
              <dd>
                <StatusBadge tone={statusTones[hospital.status]}>
                  {hospital.status}
                </StatusBadge>
              </dd>
            </div>
          </dl>
        </DetailDrawer>
      );
    },
  },
];

export function PreviewDirectory() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const data = useMemo(() => {
    const query = search.trim().toLowerCase();
    return hospitals.filter(
      (hospital) =>
        (!status || hospital.status === status) &&
        [hospital.name, hospital.code, hospital.location].some((value) =>
          value.toLowerCase().includes(query),
        ),
    );
  }, [search, status]);

  const table = useReactTable({
    data,
    columns,
    getRowId: (hospital) => hospital.code,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 5, pageIndex: 0 } },
    enableMultiSort: false,
  });
  const { pageIndex, pageSize } = table.getState().pagination;
  function clearFilters() {
    setSearch("");
    setStatus("");
  }

  return (
    <section
      id="tables"
      aria-labelledby="tables-heading"
      className="min-w-0 scroll-mt-5 rounded-[var(--radius)] border border-border bg-card shadow-sm"
    >
      <div className="px-4 pt-5 sm:px-5">
        <h2 id="tables-heading" className="text-base font-semibold">
          Tables and filters
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Search, sort, or open a sample hospital record.
        </p>
        <div className="my-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <SearchInput
            label="Search hospitals"
            placeholder="Search hospitals"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <FilterDropdown
            label="Filter by status"
            options={statusOptions}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          />
        </div>
      </div>
      {data.length > 0 ? (
        <DataTable
          table={table}
          caption="Sample hospitals"
          secondaryColumns={["location"]}
        />
      ) : (
        <EmptyState
          title="No matching hospitals"
          description="Clear the filters or try another search."
          action={
            <SecondaryButton onClick={clearFilters}>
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
    </section>
  );
}
