import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from "lucide-react";
import {
  vendorPath,
  type VendorRoute,
  type VendorYear,
} from "../../../app/navigation";
import { useTableColumns } from "../../../shared/hooks/useTableColumns";
import {
  TableColumnsMenu,
  type TableSort,
} from "../../../shared/table/TableColumnsMenu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../shared/table/table";
import { TablePagination } from "../../../shared/table/TablePagination";
import { Skeleton } from "../../../shared/components/Skeleton";
import { vendorListSchema, vendorTypeLabel } from "../api/vendorApi";
import { useVendorResource } from "../hooks/useVendorResource";

const columns = [
  { id: "name", label: "Vendor", sort: "name" },
  { id: "category", label: "Vendor type", sort: "category" },
  { id: "requested", label: "Requested spots", sort: null },
  { id: "assigned", label: "Assigned spots", sort: null },
] as const;
type Sort = "name" | "category";
const sortOptions = [
  { id: "name", label: "Vendor", directions: ["A to Z", "Z to A"] },
  { id: "category", label: "Vendor type", directions: ["A to Z", "Z to A"] },
] as const;

export function AcceptedVendors({
  year,
  navigate,
}: {
  year: VendorYear;
  navigate: (route: VendorRoute) => void;
}) {
  const [pagination, setPagination] = useState({ index: 0, size: 25 });
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TableSort<Sort>>({
    field: "name",
    ascending: true,
  });
  const columnSettings = useTableColumns(columns);
  const changeSort = (next: TableSort<Sort>) => {
    setSort(next);
    setPagination((current) => ({ ...current, index: 0 }));
  };
  const params = new URLSearchParams({
    event_year: String(year),
    stage: "accepted",
    limit: String(pagination.size),
    offset: String(pagination.index * pagination.size),
    sort: sort.field,
    direction: sort.ascending ? "asc" : "desc",
  });
  if (query.trim()) params.set("q", query.trim());
  const { state, retry } = useVendorResource(
    `/api/v1/mny/vendors?${params}`,
    vendorListSchema,
    query.trim() ? 200 : 0,
  );
  const rows = state.kind === "ready" ? state.data.items : [];
  const total = state.kind === "ready" ? state.data.total : 0;
  return (
    <section
      className="card table-card vendor-table workspace-table spot-vendors-card"
      aria-label="Accepted vendors"
      aria-busy={state.kind === "loading"}
    >
      <div className="table-tools table-filter-bar">
        <label className="search-field">
          <Search size={15} aria-hidden="true" />
          <input
            aria-label="Search accepted vendors"
            placeholder="Search vendors, contacts, and categories"
            maxLength={200}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPagination((current) => ({ ...current, index: 0 }));
            }}
          />
        </label>
        <TableColumnsMenu
          columns={columnSettings}
          options={sortOptions}
          sort={sort}
          onSort={changeSort}
        />
      </div>
      <Table aria-label="Accepted vendor applications">
        <TableHeader>
          <TableRow>
            {columnSettings.visible.map((column) => {
              const active = column.sort === sort.field;
              const Indicator = active
                ? sort.ascending
                  ? ArrowUp
                  : ArrowDown
                : ArrowUpDown;
              return (
                <TableHead
                  key={column.id}
                  scope="col"
                  aria-sort={
                    column.sort && active
                      ? sort.ascending
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {column.sort ? (
                    <button
                      className="table-sort"
                      aria-label={`Sort by ${column.label.toLowerCase()}`}
                      onClick={() =>
                        changeSort({
                          field: column.sort!,
                          ascending: active ? !sort.ascending : true,
                        })
                      }
                    >
                      {column.label} <Indicator size={13} aria-hidden="true" />
                    </button>
                  ) : (
                    column.label
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {state.kind === "loading" ? (
            Array.from({ length: pagination.size }, (_, index) => (
              <TableRow className="skeleton-row" key={index} aria-hidden="true">
                {columnSettings.visible.map((column) => (
                  <TableCell key={column.id}>
                    <Skeleton className="skeleton-cell" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : state.kind === "error" ? (
            <TableRow>
              <TableCell colSpan={columnSettings.visible.length}>
                <div role="alert">
                  Unable to load vendors.{" "}
                  <button className="button compact" onClick={retry}>
                    Try again
                  </button>
                </div>
              </TableCell>
            </TableRow>
          ) : rows.length ? (
            rows.map((row) => (
              <TableRow
                key={row.id}
                className="request-row"
                tabIndex={
                  columnSettings.hidden.includes("name") ? 0 : undefined
                }
                onKeyDown={(event) => {
                  if (
                    columnSettings.hidden.includes("name") &&
                    event.key === "Enter"
                  )
                    navigate({ year, id: row.id });
                }}
                onClick={(event) => {
                  if (
                    !(event.target instanceof Element) ||
                    !event.target.closest("a, button, input")
                  )
                    navigate({ year, id: row.id });
                }}
              >
                {columnSettings.visible.map((column) => (
                  <TableCell key={column.id}>
                    {column.id === "name" ? (
                      <a
                        className="table-link normal"
                        href={vendorPath({ year, id: row.id })}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          navigate({ year, id: row.id });
                        }}
                      >
                        {row.business_name || "Unnamed vendor"}
                      </a>
                    ) : column.id === "category" ? (
                      vendorTypeLabel(row.category) || "-"
                    ) : column.id === "requested" ? (
                      (row.requested_spot_count ?? "-")
                    ) : (
                      row.assigned_spot_labels
                        ?.filter((label) => label.trim())
                        .join(", ") || "-"
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={columnSettings.visible.length}>
                {query.trim()
                  ? "No accepted vendors match your search."
                  : `No accepted vendors for ${year}.`}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <TablePagination
        index={pagination.index}
        size={pagination.size}
        total={total}
        loading={state.kind === "loading"}
        disabled={state.kind === "error"}
        summary={state.kind === "ready" ? `${total} vendors` : ""}
        onPageChange={(index) =>
          setPagination((current) => ({ ...current, index }))
        }
        onSizeChange={(size) => setPagination({ size, index: 0 })}
      />
    </section>
  );
}
