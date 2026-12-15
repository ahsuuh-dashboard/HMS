import { flexRender, type Table } from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { SecondaryButton } from "./buttons";
import { cn } from "@/lib/utils";

export function DataTable<T>({
  table,
  caption,
  secondaryColumns,
}: {
  table: Table<T>;
  caption: string;
  secondaryColumns?: readonly string[];
}) {
  return (
    <div
      className="relative overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-y border-border bg-[#f4f7fa] text-xs text-muted-foreground">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => {
                const sorting = header.column.getIsSorted();
                const SortIcon =
                  sorting === "asc"
                    ? ArrowUp
                    : sorting === "desc"
                      ? ArrowDown
                      : ArrowUpDown;
                return (
                  <th
                    key={header.id}
                    colSpan={header.colSpan}
                    scope={header.colSpan > 1 ? "colgroup" : "col"}
                    aria-sort={
                      sorting === "asc"
                        ? "ascending"
                        : sorting === "desc"
                          ? "descending"
                          : undefined
                    }
                    className={cn(
                      "px-3 py-2.5 font-semibold sm:px-4",
                      secondaryColumns?.includes(header.column.id) &&
                        "hidden sm:table-cell",
                    )}
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex min-h-6 items-center gap-1.5 rounded-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                        <SortIcon aria-hidden="true" className="size-3.5" />
                      </button>
                    ) : (
                      flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-border">
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className="hover:bg-background">
              {row.getVisibleCells().map((cell) => (
                <td
                  key={cell.id}
                  className={cn(
                    "px-3 py-3 sm:px-4",
                    secondaryColumns?.includes(cell.column.id) &&
                      "hidden sm:table-cell",
                  )}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  pageIndex,
  pageSize,
  total,
  onPageChange,
}: {
  pageIndex: number;
  pageSize: number;
  total: number;
  onPageChange: (index: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <nav
      aria-label="Table pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3"
    >
      <p className="text-xs leading-5 text-muted-foreground" aria-live="polite">
        {total === 0
          ? "0 results"
          : `${pageIndex * pageSize + 1}–${Math.min((pageIndex + 1) * pageSize, total)} of ${total} results`}
      </p>
      <div className="flex items-center gap-2">
        <SecondaryButton
          aria-label="Previous page"
          disabled={pageIndex <= 0}
          onClick={() => onPageChange(pageIndex - 1)}
          className="size-10 px-0"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </SecondaryButton>
        <span className="min-w-16 text-center text-xs text-muted-foreground">
          Page {pageIndex + 1} of {pageCount}
        </span>
        <SecondaryButton
          aria-label="Next page"
          disabled={pageIndex >= pageCount - 1}
          onClick={() => onPageChange(pageIndex + 1)}
          className="size-10 px-0"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </SecondaryButton>
      </div>
    </nav>
  );
}
