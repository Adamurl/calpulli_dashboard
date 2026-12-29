import { useState } from "react";
import { Search } from "lucide-react";
import { vendorYearLabel, vendorYears } from "../../../app/navigation";
import { Modal } from "../../../shared/components/WorkspacePrimitives";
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
import {
  emailCategories,
  emailListSchema,
  type VendorEmail,
} from "../api/vendorEvents";
import { SentEmail } from "../components/VendorEmailPreview";
import { useVendorResource } from "../hooks/useVendorResource";
import "./vendorEmails.css";

const categoryLabels: Record<VendorEmail["category"], string> = {
  outreach: "Outreach",
  application: "Application",
  spot_selection: "Spot selection",
  spot_confirmation: "Spot confirmation",
  other: "Other",
};
const categories = [
  { value: "", label: "All categories" },
  ...emailCategories.options.map((value) => ({
    value,
    label: categoryLabels[value],
  })),
];
const years = [
  { value: "", label: "All years" },
  ...vendorYears
    .filter((year) => year !== 9999)
    .map((year) => ({
      value: String(year),
      label: vendorYearLabel(year),
    })),
];
const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function VendorEmails() {
  const [filters, setFilters] = useState({
    q: "",
    category: "",
    event_year: "",
  });
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState(25);
  const [selected, setSelected] = useState<VendorEmail | null>(null);
  const params = new URLSearchParams({
    limit: String(size),
    offset: String(index * size),
  });
  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) params.set(key, value.trim());
  }
  const { state, retry } = useVendorResource(
    `/api/v1/mny/emails?${params}`,
    emailListSchema,
    filters.q.trim() ? 200 : 0,
  );
  const loading = state.kind === "loading";
  const total = state.kind === "ready" ? state.data.total : 0;
  const filtered = filters.q.trim() || filters.category || filters.event_year;

  function update(changes: Partial<typeof filters>) {
    setFilters({ ...filters, ...changes });
    setIndex(0);
  }

  return (
    <div className="list-page paginated-list-page vendor-emails">
      <p className="muted">
        Vendor emails sent through the dashboard. Gmail replies and messages
        sent directly from Gmail aren’t included.
      </p>
      <section
        className="card table-card workspace-table"
        aria-label="Vendor emails"
        aria-busy={loading}
      >
        <div className="table-tools table-filter-bar">
          <TableStatusFilter
            label="Filter by category"
            options={categories}
            value={filters.category}
            onChange={(category) => update({ category })}
          />
          <TableStatusFilter
            label="Filter by event year"
            options={years}
            value={filters.event_year}
            onChange={(event_year) => update({ event_year })}
          />
          <label className="search-field">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search vendor emails"
              placeholder="Search by vendor, recipient, or subject"
              maxLength={200}
              value={filters.q}
              onChange={(event) => update({ q: event.target.value })}
            />
          </label>
        </div>
        <Table aria-label="Sent vendor emails">
          <TableHeader>
            <TableRow>
              {[
                "Subject",
                "Vendor / recipient",
                "Category",
                "Event year",
                "Sent",
              ].map((label) => (
                <TableHead scope="col" key={label}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.kind === "ready" && state.data.items.length > 0 ? (
              state.data.items.map((email) => (
                <TableRow key={email.id}>
                  <TableCell>
                    <button
                      className="table-link"
                      onClick={() => setSelected(email)}
                    >
                      {email.details.subject || "(No subject)"}
                    </button>
                  </TableCell>
                  <TableCell>
                    {email.vendor_name}
                    <small className="muted">{email.details.recipient}</small>
                  </TableCell>
                  <TableCell>
                    <span className="badge" data-category={email.category}>
                      {categoryLabels[email.category]}
                    </span>
                  </TableCell>
                  <TableCell>{vendorYearLabel(email.event_year)}</TableCell>
                  <TableCell>
                    <time dateTime={email.occurred_at}>
                      {dateTime.format(new Date(email.occurred_at))}
                    </time>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell className="table-empty" colSpan={5}>
                  {state.kind === "error" ? (
                    <div role="alert">
                      {state.message}{" "}
                      <button className="button compact" onClick={retry}>
                        Retry
                      </button>
                    </div>
                  ) : loading ? (
                    "Loading emails…"
                  ) : filtered ? (
                    "No emails match these filters."
                  ) : (
                    "No saved vendor emails yet."
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <TablePagination
          index={index}
          size={size}
          total={total}
          loading={loading}
          disabled={state.kind === "error"}
          summary={
            state.kind === "ready"
              ? `${total.toLocaleString()} ${total === 1 ? "email" : "emails"}`
              : null
          }
          onPageChange={setIndex}
          onSizeChange={(value) => {
            setSize(value);
            setIndex(0);
          }}
        />
      </section>
      {selected && (
        <Modal title="Sent email" wide close={() => setSelected(null)}>
          <div className="vendor-access-form">
            <SentEmail details={selected.details} />
          </div>
        </Modal>
      )}
    </div>
  );
}
