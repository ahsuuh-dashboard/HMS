import { Building2, Check } from "lucide-react";
import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { Link } from "react-router";
import { DataTable, Pagination } from "@/components/ui/data-table";
import { EmptyState, StatusBadge } from "@/components/ui/feedback";
import { SecondaryButton } from "@/components/ui/buttons";
import { FilterDropdown, SearchInput } from "@/components/ui/fields";
import {
  hospitalDirectoryPath,
  linkFocus,
  Panel,
  PlatformPageHeader,
} from "./common";
import {
  demoUsers,
  formatDate,
  plans,
  type AuditEntry,
  type PlatformUser,
} from "./demo-data";
import { usePlatformDemo } from "./platform-demo";

type RecordFilters<T> = {
  columns: ColumnDef<T>[];
  rows: T[];
  title: string;
  searchLabel: string;
  secondaryColumns: string[];
  filterLabel: string;
  filterOptions: { value: string; label: string }[];
  matches: (row: T, query: string, filter: string) => boolean;
};

function FilterableRecords<T extends { id: string }>({
  rows,
  columns,
  title,
  searchLabel,
  secondaryColumns,
  filterLabel,
  filterOptions,
  matches,
}: RecordFilters<T>) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const data = useMemo(
    () =>
      rows.filter((row) => matches(row, search.trim().toLowerCase(), filter)),
    [rows, matches, search, filter],
  );
  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: 8 } },
    enableMultiSort: false,
  });
  const { pageIndex, pageSize } = table.getState().pagination;
  return (
    <Panel
      title={title}
      actions={
        (search || filter) && (
          <SecondaryButton
            onClick={() => {
              setSearch("");
              setFilter("");
            }}
          >
            Clear filters
          </SecondaryButton>
        )
      }
    >
      <div className="grid gap-2 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
        <SearchInput
          label={searchLabel}
          placeholder={searchLabel}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <FilterDropdown
          label={filterLabel}
          options={filterOptions}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      {data.length > 0 ? (
        <DataTable
          table={table}
          caption={title}
          secondaryColumns={secondaryColumns}
        />
      ) : (
        <EmptyState
          title="No matching records"
          description="Change or clear the filters to view more records."
        />
      )}
      <Pagination
        pageIndex={pageIndex}
        pageSize={pageSize}
        total={data.length}
        onPageChange={(index) => table.setPageIndex(index)}
      />
    </Panel>
  );
}

const userColumns: ColumnDef<PlatformUser>[] = [
  {
    accessorKey: "name",
    header: "User",
    cell: ({ row }) => (
      <div>
        <p className="font-semibold">{row.original.name}</p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {row.original.email}
        </p>
      </div>
    ),
  },
  { accessorKey: "role", header: "Platform role" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge
        tone={row.original.status === "Active" ? "success" : "warning"}
      >
        {row.original.status}
      </StatusBadge>
    ),
  },
];

export function PlatformUsers() {
  return (
    <>
      <PlatformPageHeader
        title="Platform users"
        description="Review sample platform operators, their assigned roles, and invitation status."
      />
      <FilterableRecords
        title="Platform user directory"
        rows={demoUsers}
        columns={userColumns}
        secondaryColumns={[]}
        searchLabel="Search platform users"
        filterLabel="User status"
        filterOptions={[
          { value: "", label: "All statuses" },
          { value: "Active", label: "Active" },
          { value: "Invited", label: "Invited" },
        ]}
        matches={(row, query, filter) =>
          (!filter || row.status === filter) &&
          [row.name, row.email, row.role].some((value) =>
            value.toLowerCase().includes(query),
          )
        }
      />
    </>
  );
}

export function PlatformAuditLog() {
  const { audit, settings } = usePlatformDemo();
  const columns = useMemo<ColumnDef<AuditEntry>[]>(
    () => [
      {
        accessorKey: "action",
        header: "Event",
        cell: ({ row }) => (
          <div>
            <p className="font-semibold">{row.original.action}</p>
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {row.original.target}
            </p>
          </div>
        ),
      },
      { accessorKey: "actor", header: "Actor" },
      {
        accessorKey: "time",
        header: "Timestamp",
        cell: ({ row }) => (
          <time dateTime={row.original.time}>
            {formatDate(row.original.time, settings.timeZone, true)}
          </time>
        ),
      },
    ],
    [settings.timeZone],
  );
  return (
    <>
      <PlatformPageHeader
        title="Global audit logs"
        description={
          "Review synthetic seed activity and changes made during this demo session. Times shown in " +
          settings.timeZone +
          "."
        }
      />
      <FilterableRecords
        title="Platform activity"
        rows={audit}
        columns={columns}
        secondaryColumns={["actor"]}
        searchLabel="Search events, targets, or actors"
        filterLabel="Event type"
        filterOptions={[
          { value: "", label: "All events" },
          ...Array.from(new Set(audit.map((entry) => entry.action))).map(
            (value) => ({ value, label: value }),
          ),
        ]}
        matches={(row, query, filter) =>
          (!filter || row.action === filter) &&
          [row.action, row.actor, row.target].some((value) =>
            value.toLowerCase().includes(query),
          )
        }
      />
    </>
  );
}

export function SubscriptionPlans() {
  const { hospitals } = usePlatformDemo();
  return (
    <>
      <PlatformPageHeader
        title="Subscription plans"
        description="Compare sample plan capabilities and see how many hospitals are assigned to each."
      />
      <div className="grid items-start gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(plans).map(([id, plan]) => {
          const assigned = hospitals.filter(
            (hospital) => hospital.planId === id,
          ).length;
          return (
            <section
              key={id}
              className="min-w-0 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm"
            >
              <span className="mb-4 grid size-9 place-items-center rounded-md bg-accent text-accent-foreground">
                <Building2 aria-hidden="true" className="size-4" />
              </span>
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {plan.summary}
              </p>
              <ul className="my-5 grid gap-2 border-t border-border pt-4 text-sm">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-primary"
                    />
                    {feature}
                  </li>
                ))}
              </ul>
              <Link
                to={hospitalDirectoryPath + "?plan=" + id}
                className={linkFocus + " text-sm font-semibold"}
              >
                {assigned} {assigned === 1 ? "hospital" : "hospitals"} assigned
              </Link>
            </section>
          );
        })}
      </div>
    </>
  );
}
