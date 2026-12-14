import { useTableColumns } from "../../../shared/hooks/useTableColumns";
import { optionalText } from "../../../shared/utils/display";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  RefreshCw,
  Search,
} from "lucide-react";
import { z } from "zod";
import {
  vendorPath,
  vendorYearLabel,
  vendorYears,
} from "../../../app/navigation";
import type { VendorRoute, VendorYear } from "../../../app/navigation";
import type { LoadState } from "../../presentations/api/presentationApi";
import {
  vendorCategoriesSchema,
  vendorDetailSchema,
  vendorIndexPath as indexPath,
  vendorListSchema,
  vendorStatsSchema,
  vendorStages,
  vendorStatisticsPath,
  vendorTypeLabel,
} from "../api/vendorApi";
import { VendorRecord } from "../components/VendorDetail";
import { VendorDetailSkeleton } from "../components/VendorDetailSkeleton";
import { VendorBulkEditor } from "../components/VendorBulkEditor";
import { Skeleton } from "../../../shared/components/Skeleton";
import { TrendMetricCard } from "../../../shared/components/TrendMetricCard";
import type { VendorStage, VendorSummary } from "../api/vendorApi";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../shared/table/table";
import { TablePagination } from "../../../shared/table/TablePagination";
import { TableStatusFilter } from "../../../shared/table/TableStatusFilter";
import { TableColumnsMenu } from "../../../shared/table/TableColumnsMenu";
import type {
  SortOption,
  TableSort,
} from "../../../shared/table/TableColumnsMenu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRadioItemIndicator,
  DropdownMenuTrigger,
} from "../../../shared/ui/dropdown-menu";
import { useVendorResource } from "../hooks/useVendorResource";
import { apiFetch, ApiError } from "../../../shared/api/apiClient";
import { toast } from "../../../shared/ui/toast";

type VendorNavigate = (route: VendorRoute) => void;
const columns = [
  { id: "received", label: "Applied on", sort: "received" },
  { id: "name", label: "Vendor", sort: "name" },
  { id: "contact", label: "Contact name", sort: null },
  { id: "category", label: "Vendor type", sort: null },
  { id: "count", label: "Requested spots", sort: null },
  { id: "spots", label: "Assigned spots", sort: null },
  { id: "deadline", label: "Paid before deadline", sort: null },
  { id: "stage", label: "Application status", sort: null },
] as const;
type Column = (typeof columns)[number]["id"];
const vendorSortOptions = [
  {
    id: "received",
    label: "Applied on",
    directions: ["Oldest first", "Newest first"],
  },
  { id: "name", label: "Vendor", directions: ["A to Z", "Z to A"] },
  { id: "contact", label: "Contact name", directions: ["A to Z", "Z to A"] },
  { id: "category", label: "Vendor type", directions: ["A to Z", "Z to A"] },
  {
    id: "stage",
    label: "Application status",
    directions: ["Applied to denied", "Denied to applied"],
  },
] as const satisfies readonly SortOption<string>[];
type VendorSort = (typeof vendorSortOptions)[number]["id"];
const stages: { label: string; value: VendorStage | null }[] = [
  { label: "All", value: null },
  { label: "Applied", value: "applied" },
  { label: "Hold", value: "hold" },
  { label: "Accepted", value: "accepted" },
  { label: "Denied", value: "declined" },
];
const applicationDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});
const metrics = [
  { key: "total_vendors", label: "Applications" },
  { key: "total_paid", label: "Total paid" },
  { key: "requested_spots", label: "Requested spots" },
  { key: "assigned_spots", label: "Assigned spots" },
] as const;

const number = new Intl.NumberFormat();
const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="data-error" role="alert">
      <p>{message}</p>
      <button className="button" onClick={retry}>
        <RefreshCw size={14} />
        Try again
      </button>
    </div>
  );
}

function follow(
  event: MouseEvent<HTMLAnchorElement>,
  route: VendorRoute,
  navigate: VendorNavigate,
) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(route);
}

export function VendorStatistics({
  year,
  navigate,
  state,
  retry,
}: {
  year: VendorYear;
  navigate: VendorNavigate;
  state: LoadState<z.infer<typeof vendorStatsSchema>>;
  retry: () => void;
}) {
  return (
    <section
      className="request-stats vendor-stats"
      aria-label={`${year} vendor statistics`}
      aria-busy={state.kind === "loading"}
    >
      <div className="period-menu">
        <DropdownMenu>
          <DropdownMenuTrigger
            className="vendor-year-trigger"
            aria-label={`Event year, ${vendorYearLabel(year)}`}
          >
            <CalendarDays size={13} aria-hidden="true" />
            <span>{vendorYearLabel(year)}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent aria-label="Event year">
            <DropdownMenuRadioGroup
              value={year}
              onValueChange={(value) => {
                const selected = vendorYears.find((option) => option === value);
                if (selected && selected !== year)
                  navigate({ year: selected, id: null });
              }}
            >
              {vendorYears.map((option) => (
                <DropdownMenuRadioItem
                  className="dropdown-menu-item"
                  key={option}
                  value={option}
                  closeOnClick
                >
                  {vendorYearLabel(option)}
                  <DropdownMenuRadioItemIndicator>
                    <Check size={14} aria-hidden="true" />
                  </DropdownMenuRadioItemIndicator>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {state.kind === "error" ? (
        <div className="stats-error">
          <LoadError message={state.message} retry={retry} />
        </div>
      ) : (
        metrics.map(({ key, label }) => {
          const zeroWhenEmpty =
            key === "total_paid" || key === "requested_spots";
          const value =
            state.kind === "ready"
              ? (state.data[key] ?? (zeroWhenEmpty ? 0 : null))
              : null;
          if (key === "total_vendors") {
            return (
              <TrendMetricCard
                key={key}
                label={label}
                value={
                  state.kind === "ready" ? (
                    number.format(state.data.total_vendors)
                  ) : (
                    <Skeleton className="skeleton-stat-value" />
                  )
                }
                currentTotal={
                  state.kind === "ready" ? state.data.total_vendors : undefined
                }
                previousTotal={
                  state.kind === "ready"
                    ? state.data.previous_vendors_as_of
                    : undefined
                }
                comparisonLabel="same date last year"
              />
            );
          }
          return (
            <TrendMetricCard
              key={key}
              label={label}
              value={
                state.kind === "loading" ? (
                  <Skeleton className="skeleton-stat-value" />
                ) : value === null ? (
                  <span className="muted">-</span>
                ) : key === "total_paid" ? (
                  currency.format(value)
                ) : (
                  number.format(value)
                )
              }
            />
          );
        })
      )}
    </section>
  );
}

function labelsText(labels: string[] | null) {
  return labels?.map(optionalText).filter(Boolean).join(", ") || "-";
}

function paidText(paid: boolean | null) {
  return paid === null ? "-" : paid ? "Yes" : "No";
}

function SelectionCheckbox({
  checked,
  mixed = false,
  label,
  onChange,
}: {
  checked: boolean;
  mixed?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      aria-label={label}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

function VendorIndex({
  year,
  navigate,
  revision,
  yearTotal,
  yearTotalLoading,
  onSaved,
}: {
  year: VendorYear;
  navigate: VendorNavigate;
  revision: number;
  yearTotal: number | null;
  yearTotalLoading: boolean;
  onSaved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<VendorSummary[]>([]);
  const [accepting, setAccepting] = useState(false);
  const [stage, setStage] = useState<VendorStage | null>(null);
  const [sort, setSort] = useState<TableSort<VendorSort>>({
    field: "received",
    ascending: false,
  });
  const columnSettings = useTableColumns(columns);
  const [pagination, setPagination] = useState({ index: 0, size: 25 });
  const filters = new URLSearchParams({
    event_year: String(year),
    limit: String(pagination.size),
    offset: String(pagination.index * pagination.size),
    sort: sort.field,
    direction: sort.ascending ? "asc" : "desc",
  });
  if (query.trim()) filters.set("q", query.trim());
  if (stage) filters.set("stage", stage);
  const { state, retry } = useVendorResource(
    `${indexPath}?${filters}`,
    vendorListSchema,
    query.trim() ? 200 : 0,
    revision,
  );
  const loading = state.kind === "loading";
  const rows = state.kind === "ready" ? state.data.items : [];
  const total = state.kind === "ready" ? state.data.total : 0;
  const visibleColumns = columnSettings.visible;
  const nameHidden = columnSettings.hidden.includes("name");

  async function acceptSelected() {
    const changes = selected.filter((vendor) => vendor.stage !== "accepted");
    if (!changes.length || selected.length > 100 || accepting) return;
    setAccepting(true);
    try {
      await apiFetch(`/api/v1/mny/vendors/bulk-edit?event_year=${year}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: changes.map((vendor) => ({
            id: vendor.id,
            expected_stage: vendor.stage,
            expected_category: vendor.category,
            stage: "accepted",
          })),
        }),
      });
      setSelected([]);
      onSaved();
      toast.add({
        title: `${changes.length} vendors set to accepted`,
        type: "success",
      });
    } catch (error) {
      toast.add({
        title:
          error instanceof ApiError
            ? error.message
            : "Unable to update vendors. Please try again.",
        type: "error",
      });
    } finally {
      setAccepting(false);
    }
  }

  function changeSort(next: TableSort<VendorSort>) {
    setSort(next);
    setPage(0);
  }

  function setPage(index: number) {
    setPagination((current) => ({ ...current, index }));
  }

  useEffect(() => {
    if (state.kind !== "ready") return;
    const last = Math.max(0, Math.ceil(state.data.total / pagination.size) - 1);
    if (pagination.index > last) {
      setPagination({ size: pagination.size, index: last });
    }
  }, [state, pagination]);

  return (
    <section
      className="card table-card vendor-table workspace-table"
      aria-label="Vendors"
      aria-busy={loading}
    >
      <div className="table-tools table-filter-bar">
        <TableStatusFilter
          label="Filter by application status"
          value={stage ?? ""}
          options={stages.map(({ label, value }) => ({
            label,
            value: value ?? "",
          }))}
          onChange={(value) => {
            setStage(
              value === "applied" ||
                value === "accepted" ||
                value === "declined"
                ? value
                : null,
            );
            setPage(0);
          }}
        />
        <label className="search-field">
          <Search size={15} aria-hidden="true" />
          <input
            aria-label="Search vendors"
            placeholder="Search vendors, contacts, and categories"
            maxLength={200}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <TableColumnsMenu
          columns={columnSettings}
          options={vendorSortOptions}
          sort={sort}
          onSort={changeSort}
        />
      </div>
      <Table aria-label="Vendor applications">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">
              <SelectionCheckbox
                label="Select all vendors on this page"
                checked={
                  rows.length > 0 &&
                  rows.every((row) =>
                    selected.some((item) => item.id === row.id),
                  )
                }
                mixed={
                  rows.some((row) =>
                    selected.some((item) => item.id === row.id),
                  ) &&
                  !rows.every((row) =>
                    selected.some((item) => item.id === row.id),
                  )
                }
                onChange={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [
                          ...current.filter(
                            (item) => !rows.some((row) => row.id === item.id),
                          ),
                          ...rows,
                        ]
                      : [],
                  )
                }
              />
            </TableHead>
            {visibleColumns.map(({ id, label, sort: key }, index) => {
              const active = id === sort.field;
              const Indicator = active
                ? sort.ascending
                  ? ArrowUp
                  : ArrowDown
                : ArrowUpDown;
              return (
                <TableHead
                  key={id}
                  scope="col"
                  className={
                    selected.length > 0 && index === 0
                      ? "vendor-selection-header"
                      : undefined
                  }
                  aria-sort={
                    active
                      ? sort.ascending
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  <span
                    className={
                      selected.length > 0 ? "vendor-header-hidden" : undefined
                    }
                  >
                    {key ? (
                      <button
                        className="table-sort"
                        aria-label={`Sort by ${label.toLowerCase()}`}
                        onClick={() =>
                          changeSort({
                            field: key,
                            ascending: active
                              ? !sort.ascending
                              : key !== "received",
                          })
                        }
                      >
                        {label} <Indicator size={13} aria-hidden="true" />
                      </button>
                    ) : (
                      label
                    )}
                  </span>
                  {selected.length > 0 && index === 0 && (
                    <div className="vendor-selection-bar">
                      <span>{selected.length} selected</span>
                      <button
                        className="button"
                        disabled={selected.length > 100 || accepting}
                        title={
                          selected.length > 100
                            ? "Select at most 100 vendors to edit together"
                            : undefined
                        }
                        onClick={() =>
                          navigate({
                            year,
                            id: null,
                            bulkIds: selected.map((vendor) => vendor.id),
                          })
                        }
                      >
                        Bulk edit
                      </button>
                      <button
                        className="button"
                        disabled={
                          accepting ||
                          selected.length > 100 ||
                          selected.every(
                            (vendor) => vendor.stage === "accepted",
                          )
                        }
                        onClick={() => void acceptSelected()}
                      >
                        {accepting ? "Updating…" : "Set to accepted"}
                      </button>
                    </div>
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: pagination.size }, (_, index) => (
              <TableRow className="skeleton-row" key={index} aria-hidden="true">
                <TableCell>
                  <Skeleton className="skeleton-checkbox" />
                </TableCell>
                {visibleColumns.map(({ id }) => (
                  <TableCell key={id}>
                    <Skeleton className="skeleton-cell" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : state.kind === "error" ? (
            <TableRow>
              <TableCell
                className="table-empty"
                colSpan={visibleColumns.length + 1}
              >
                <LoadError message={state.message} retry={retry} />
              </TableCell>
            </TableRow>
          ) : rows.length ? (
            rows.map((row) => {
              const route = { year, id: row.id };
              const businessName = optionalText(row.business_name);
              const badge = vendorStages[row.stage];
              const submitted = row.submitted_at
                ? new Date(row.submitted_at)
                : null;
              const values: Record<Column, ReactNode> = {
                name: (
                  <a
                    className="table-link normal"
                    aria-label={
                      businessName ? undefined : "Open unnamed vendor"
                    }
                    href={vendorPath(route)}
                    onClick={(event) => {
                      event.stopPropagation();
                      follow(event, route, navigate);
                    }}
                  >
                    {businessName ?? "-"}
                  </a>
                ),
                stage:
                  row.stage === "unknown" ? (
                    "-"
                  ) : (
                    <span className={`badge ${badge.color}`}>
                      <Circle size={8} aria-hidden="true" />
                      {badge.label}
                    </span>
                  ),
                contact: optionalText(row.contact_name) || "-",
                category: vendorTypeLabel(row.category) || "-",
                received:
                  submitted && Number.isFinite(submitted.getTime())
                    ? applicationDate.format(submitted)
                    : "-",
                count: row.requested_spot_count ?? "-",
                spots: labelsText(row.assigned_spot_labels),
                deadline: paidText(row.paid_before_deadline),
              };
              return (
                <TableRow
                  className="request-row"
                  key={row.id}
                  tabIndex={nameHidden ? 0 : undefined}
                  aria-label={
                    nameHidden
                      ? `Open vendor ${businessName ?? "record"}`
                      : undefined
                  }
                  onKeyDown={(event) => {
                    if (nameHidden && event.key === "Enter") navigate(route);
                  }}
                  onClick={(event) => {
                    if (
                      !(event.target instanceof Element) ||
                      !event.target.closest("input,label,button,a,select")
                    )
                      navigate(route);
                  }}
                  data-state={
                    selected.some((item) => item.id === row.id)
                      ? "selected"
                      : undefined
                  }
                >
                  <TableCell>
                    <SelectionCheckbox
                      label={`Select vendor ${businessName || row.id}`}
                      checked={selected.some((item) => item.id === row.id)}
                      onChange={(checked) =>
                        setSelected((current) =>
                          checked
                            ? [...current, row]
                            : current.filter((item) => item.id !== row.id),
                        )
                      }
                    />
                  </TableCell>
                  {visibleColumns.map(({ id }) => (
                    <TableCell key={id}>{values[id]}</TableCell>
                  ))}
                </TableRow>
              );
            })
          ) : (
            <TableRow>
              <TableCell
                className="table-empty"
                colSpan={visibleColumns.length + 1}
              >
                No vendors match this view.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <TablePagination
        index={pagination.index}
        size={pagination.size}
        total={total}
        loading={loading}
        disabled={state.kind === "error"}
        summary={`${number.format(total)} vendors`}
        onPageChange={setPage}
        onSizeChange={(size) => setPagination({ index: 0, size })}
      />
    </section>
  );
}

function VendorIndexPage({
  year,
  navigate,
  revision,
  hidden,
  onSaved,
}: {
  year: VendorYear;
  navigate: VendorNavigate;
  revision: number;
  hidden: boolean;
  onSaved: () => void;
}) {
  const { state, retry } = useVendorResource(
    vendorStatisticsPath(year),
    vendorStatsSchema,
    0,
    revision,
  );
  return (
    <div className="list-page paginated-list-page" hidden={hidden}>
      <VendorStatistics
        year={year}
        navigate={navigate}
        state={state}
        retry={retry}
      />
      <VendorIndex
        key={year}
        year={year}
        navigate={navigate}
        revision={revision}
        yearTotal={state.kind === "ready" ? state.data.total_vendors : null}
        yearTotalLoading={state.kind === "loading"}
        onSaved={onSaved}
      />
    </div>
  );
}

function VendorBulkPage({
  year,
  ids,
  navigate,
  saved,
}: {
  year: VendorYear;
  ids: string[];
  navigate: VendorNavigate;
  saved: () => void;
}) {
  const params = new URLSearchParams({
    event_year: String(year),
    limit: "100",
  });
  ids.forEach((id) => params.append("ids", id));
  const { state, retry } = useVendorResource(
    `${indexPath}?${params}`,
    vendorListSchema,
  );
  const { state: categories } = useVendorResource(
    "/api/v1/mny/vendors/categories",
    vendorCategoriesSchema,
  );
  const close = () => navigate({ year, id: null });
  if (state.kind === "ready" && state.data.items.length === ids.length)
    return (
      <VendorBulkEditor
        selected={state.data.items}
        categories={categories.kind === "ready" ? categories.data : []}
        year={year}
        close={close}
        saved={saved}
      />
    );
  return (
    <div className="vendor-bulk-page">
      <button className="text-button" onClick={close}>
        <ArrowLeft size={16} />
        Back to vendors
      </button>
      {state.kind === "loading" ? (
        <p role="status">Loading selected vendors…</p>
      ) : state.kind === "error" ? (
        <LoadError message={state.message} retry={retry} />
      ) : (
        <p role="alert">
          Some selected vendors are no longer available in this event year.
          Return to the list and select them again.
        </p>
      )}
    </div>
  );
}

function VendorDetailPage({
  staffName,
  year,
  id,
  navigate,
  setHeaderActions,
  onSaved,
}: {
  year: VendorYear;
  staffName: string;
  id: string;
  navigate: VendorNavigate;
  setHeaderActions: (actions: ReactNode) => void;
  onSaved: () => void;
}) {
  const recordPath = `${indexPath}/${encodeURIComponent(id)}` as const;
  const path = `${recordPath}?event_year=${year}` as const;
  const { state, retry } = useVendorResource(path, vendorDetailSchema);
  const { state: categoryState } = useVendorResource(
    "/api/v1/mny/vendors/categories",
    vendorCategoriesSchema,
  );
  if (state.kind === "ready") {
    return (
      <VendorRecord
        initial={state.data}
        categories={categoryState.kind === "ready" ? categoryState.data : []}
        path={path}
        decisionPath={`${recordPath}/decision?event_year=${year}`}
        commentPath={`${recordPath}/comments?event_year=${year}`}
        staffName={staffName}
        move={(vendorId) => navigate({ year, id: vendorId })}
        setHeaderActions={setHeaderActions}
        onSaved={onSaved}
      />
    );
  }

  return (
    <div
      className="detail-page live-detail"
      aria-busy={state.kind === "loading"}
    >
      {state.kind === "loading" ? (
        <VendorDetailSkeleton />
      ) : (
        <LoadError message={state.message} retry={retry} />
      )}
    </div>
  );
}

export function VendorsWorkspace({
  route,
  navigate,
  staffName,
  setHeaderActions,
}: {
  route: VendorRoute;
  staffName: string;
  navigate: VendorNavigate;
  setHeaderActions: (actions: ReactNode) => void;
}) {
  const { year, id, bulkIds } = route;
  const [revision, setRevision] = useState(0);
  const [indexVisited, setIndexVisited] = useState(id === null);
  useEffect(() => {
    if (!id) setIndexVisited(true);
  }, [id]);
  if (bulkIds)
    return (
      <VendorBulkPage
        key={`${year}:${bulkIds.join(",")}`}
        year={year}
        ids={bulkIds}
        navigate={navigate}
        saved={() => setRevision((value) => value + 1)}
      />
    );
  return (
    <>
      {(!id || indexVisited) && (
        <VendorIndexPage
          year={year}
          navigate={navigate}
          revision={revision}
          hidden={Boolean(id)}
          onSaved={() => setRevision((value) => value + 1)}
        />
      )}
      {id && (
        <VendorDetailPage
          key={`${year}:${id}`}
          year={year}
          staffName={staffName}
          id={id}
          navigate={navigate}
          setHeaderActions={setHeaderActions}
          onSaved={() => setRevision((value) => value + 1)}
        />
      )}
    </>
  );
}
