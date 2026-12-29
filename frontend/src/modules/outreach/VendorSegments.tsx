import { TableStatusFilter } from "../../shared/table/TableStatusFilter";
import { useTableColumns } from "../../shared/hooks/useTableColumns";
import { SelectionCheckbox } from "../../shared/table/SelectionCheckbox";
import {
  TableColumnsMenu,
  type TableSort,
} from "../../shared/table/TableColumnsMenu";
import { TablePagination } from "../../shared/table/TablePagination";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Search, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { z } from "zod";
import { vendorPath } from "../../app/navigation";
import { ApiError, apiFetch } from "../../shared/api/apiClient";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { useVendorResource } from "../vendors/hooks/useVendorResource";
import "./vendorSegments.css";

import {
  segmentCatalog,
  segmentId,
  segmentPath,
  invitationQuery,
} from "./segmentCatalog";
const columns = [
  { id: "name", label: "Vendor", directions: ["A to Z", "Z to A"] },
  { id: "email", label: "Email", directions: ["A to Z", "Z to A"] },
  { id: "phone", label: "Phone", directions: ["Ascending", "Descending"] },
  { id: "year", label: "Year", directions: ["Oldest", "Newest"] },
] as const;
type Column = (typeof columns)[number]["id"];
type Props = {
  id?: string;
  open: (id: string) => void;
  headerTarget?: HTMLElement | null;
  invitation?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onCreated?: (id: string) => void;
  onChoose?: (id: string) => void;
};
const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Los_Angeles",
});

export function VendorSegments({
  id,
  open,
  headerTarget,
  invitation,
  onBusyChange,
  onCreated,
  onChoose,
}: Props) {
  const scope = invitation ? invitationQuery : "";
  const path = `${segmentPath}${scope}` as const;
  const { state, retry } = useVendorResource(path, segmentCatalog);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const columnSettings = useTableColumns(columns);
  const [sort, setSort] = useState<TableSort<Column>>({
    field: "name",
    ascending: true,
  });
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
  function changeSort(next: TableSort<Column>) {
    setPage(0);
    setSort(next);
  }
  function select(ids: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const value of ids)
        if (checked) next.add(value);
        else next.delete(value);
      return next;
    });
  }

  const [showOthers, setShowOthers] = useState(false);
  if (state.kind === "loading")
    return (
      <p className="list-page" role="status">
        Loading segments…
      </p>
    );
  if (state.kind === "error")
    return (
      <section className="list-page">
        <p role="alert">{state.message}</p>
        <button className="button" onClick={retry}>
          Try again
        </button>
      </section>
    );
  const { contacts, segments } = state.data;
  const current = segments.find((s) => s.id === id);
  const creating = id === "new";
  if (id && !creating && !current)
    return (
      <p className="list-page" role="alert">
        Segment not found.
      </p>
    );
  const included = new Set(current?.member_ids);
  const excluded = new Set(current?.excluded_ids);
  const invitations = segments.find((s) => s.id === "apply");
  const selectable = invitations
    ? new Set([...invitations.member_ids, ...invitations.excluded_ids])
    : null;
  const filtered = contacts
    .filter((c) => {
      if ((creating || showOthers) && selectable && !selectable.has(c.id))
        return false;
      const inView =
        creating ||
        (showOthers
          ? current?.automatic
            ? excluded.has(c.id)
            : !included.has(c.id)
          : included.has(c.id));
      return (
        inView &&
        [c.name, c.email, c.phone, c.year]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort(
      (a, b) =>
        String(a[sort.field] ?? "").localeCompare(
          String(b[sort.field] ?? ""),
          "en",
          { numeric: true, sensitivity: "base" },
        ) * (sort.ascending ? 1 : -1),
    );
  const rows = filtered.slice(page * size, (page + 1) * size);
  const checkedCount = rows.filter((row) => selected.has(row.id)).length;
  const bulk = selected.size > 0 && !creating;
  async function save() {
    if (pending) return;
    setPending(true);
    onBusyChange?.(true);
    setError("");
    try {
      if (current && selected.size) {
        await apiFetch(`${segmentPath}/${current.id}/members${scope}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            included: showOthers,
            member_ids: [...selected],
          }),
        });
      } else if (creating) {
        const response = await apiFetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            member_ids: [...selected],
          }),
        });
        const created = z
          .object({ id: segmentId })
          .parse(await response.json());
        if (mounted.current) (onCreated ?? open)(created.id);
        return;
      }
      setSelected(new Set());
      setPage(0);
      retry();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409 && creating
          ? "A segment with that name already exists."
          : e instanceof ApiError
            ? e.message
            : "Could not save the segment. Please try again.",
      );
    } finally {
      setPending(false);
      onBusyChange?.(false);
    }
  }
  const action = creating ? (
    <button
      className="button primary"
      disabled={pending || !name.trim()}
      onClick={() => save()}
    >
      Create segment ({selected.size})
    </button>
  ) : !current ? (
    <button className="button" onClick={() => open("new")}>
      <Plus size={14} aria-hidden />
      New segment
    </button>
  ) : (
    <>
      <h2 className="segment-title" title={current.name}>
        {current.name} ({included.size})
      </h2>
      {onChoose && (
        <button
          type="button"
          className="button primary"
          disabled={pending || bulk}
          onClick={() => onChoose(current.id)}
        >
          Use segment
        </button>
      )}
    </>
  );
  return (
    <div
      className={`list-page vendor-segments ${id ? "paginated-list-page" : "outreach-page"}`}
    >
      {headerTarget && action ? createPortal(action, headerTarget) : action}
      <section
        className={
          id
            ? "card table-card vendor-table workspace-table"
            : "workspace-table segment-directory"
        }
      >
        {!id ? (
          <Table aria-label="Segments">
            <TableHeader>
              <TableRow>
                <TableHead>Segment</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Included</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {segments.map((s) => (
                <TableRow
                  key={s.id}
                  className="segment-row"
                  onClick={() => open(s.id)}
                >
                  <TableCell>
                    <button className="table-link">{s.name}</button>
                  </TableCell>
                  <TableCell>{date.format(new Date(s.created_at))}</TableCell>
                  <TableCell>{s.member_ids.length}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <>
            {creating && (
              <div className="segment-tools">
                <input
                  disabled={pending}
                  autoFocus
                  aria-label="Segment name"
                  maxLength={100}
                  placeholder="Segment name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}
            <div className="table-tools table-filter-bar">
              {current && (
                <TableStatusFilter
                  label="Filter segment vendors"
                  value={showOthers ? "others" : "members"}
                  options={[
                    { label: "All", value: "members" },
                    {
                      label: current.automatic
                        ? `Excluded (${excluded.size})`
                        : "Add vendors",
                      value: "others",
                    },
                  ]}
                  onChange={(value) => {
                    if (pending) return;
                    setShowOthers(value === "others");
                    setSelected(new Set());
                    setPage(0);
                    setQuery("");
                    setError("");
                  }}
                />
              )}
              <label className="search-field">
                <Search size={15} aria-hidden />
                <input
                  type="search"
                  aria-label="Search vendors"
                  placeholder="Search vendors, emails, or phone numbers"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                    if (!creating) setSelected(new Set());
                  }}
                />
              </label>
              <TableColumnsMenu
                columns={columnSettings}
                options={columns}
                sort={sort}
                onSort={changeSort}
              />
            </div>
            {error && <p role="alert">{error}</p>}
            <Table aria-label="Vendors">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">
                    <SelectionCheckbox
                      label="Select all vendors on this page"
                      disabled={pending || !rows.length}
                      checked={!!rows.length && checkedCount === rows.length}
                      mixed={checkedCount > 0 && checkedCount < rows.length}
                      onChange={(checked) =>
                        select(
                          rows.map((c) => c.id),
                          checked,
                        )
                      }
                    />
                  </TableHead>
                  {columnSettings.visible.map(({ id: field, label }, index) => {
                    const active = sort.field === field;
                    const Indicator = active
                      ? sort.ascending
                        ? ArrowUp
                        : ArrowDown
                      : ArrowUpDown;
                    return (
                      <TableHead
                        key={field}
                        scope="col"
                        className={
                          bulk && index === 0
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
                          className={bulk ? "vendor-header-hidden" : undefined}
                        >
                          <button
                            className="table-sort"
                            aria-label={`Sort by ${label.toLowerCase()}`}
                            onClick={() =>
                              changeSort({
                                field,
                                ascending: !active || !sort.ascending,
                              })
                            }
                          >
                            {label}
                            <Indicator size={13} aria-hidden />
                          </button>
                        </span>
                        {bulk && index === 0 && (
                          <div className="vendor-selection-bar">
                            <span>{selected.size} selected</span>
                            <button
                              className="button"
                              disabled={pending}
                              onClick={save}
                            >
                              {showOthers
                                ? current?.automatic
                                  ? "Restore"
                                  : "Add to segment"
                                : "Remove from segment"}
                            </button>
                          </div>
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow
                    key={c.id}
                    data-state={selected.has(c.id) ? "selected" : undefined}
                  >
                    <TableCell>
                      <SelectionCheckbox
                        label={`Select vendor ${c.name}`}
                        disabled={pending}
                        checked={selected.has(c.id)}
                        onChange={(checked) => select([c.id], checked)}
                      />
                    </TableCell>
                    {columnSettings.visible.map(({ id: field }) => (
                      <TableCell key={field}>
                        {field === "name" ? (
                          <a
                            className="table-link normal"
                            href={vendorPath({ year: c.year, id: c.id })}
                            target={onBusyChange ? "_blank" : undefined}
                            rel={
                              onBusyChange ? "noopener noreferrer" : undefined
                            }
                          >
                            {c.name || "Unnamed vendor"}
                          </a>
                        ) : (
                          c[field] || "—"
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {!rows.length && (
                  <TableRow>
                    <TableCell
                      className="table-empty"
                      colSpan={columnSettings.visible.length + 1}
                    >
                      {query
                        ? "No matching vendors."
                        : showOthers
                          ? "No other vendors."
                          : "No vendors in this segment."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <TablePagination
              index={page}
              size={size}
              total={filtered.length}
              loading={false}
              disabled={pending}
              summary={`${filtered.length} ${filtered.length === 1 ? "vendor" : "vendors"}`}
              onPageChange={setPage}
              onSizeChange={(next) => {
                setPage(0);
                setSize(next);
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
