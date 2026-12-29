import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Search } from "lucide-react";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import { Skeleton } from "../../shared/components/Skeleton";
import { TrendMetricCard } from "../../shared/components/TrendMetricCard";
import { useTableColumns } from "../../shared/hooks/useTableColumns";
import {
  TableColumnsMenu,
  type TableSort,
} from "../../shared/table/TableColumnsMenu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { TablePagination } from "../../shared/table/TablePagination";
import { TableStatusFilter } from "../../shared/table/TableStatusFilter";
import { useVendorResource } from "../vendors/hooks/useVendorResource";
import {
  hasPendingJob,
  hasPendingPage,
  hasPendingRecent,
  historySchema,
  jobs,
  jobTotals,
  pageSchema,
  recentSchema,
  type Delivery,
  type Job,
  type Totals,
} from "./sendHistoryData";
import { BatchProgress } from "./BatchProgress";
import "./sendHistory.css";

const metrics = [
  { id: "recipients", label: "Recipients" },
  { id: "sent", label: "Sent" },
  { id: "failed", label: "Failed" },
  { id: "uncertain", label: "Uncertain" },
  { id: "pending", label: "Pending" },
] as const;
const dates = [
  {
    id: "last_sent_at",
    label: "Last sent",
    directions: ["Oldest first", "Newest first"],
  },
  {
    id: "approved_at",
    label: "Approved",
    directions: ["Oldest first", "Newest first"],
  },
] as const;
const sortOptions = [
  ...dates,
  {
    id: "template_name",
    label: "Template name",
    directions: ["A to Z", "Z to A"],
  },
] as const;
const columns = [...dates, ...metrics];
type HistoryView = {
  index: number;
  size: number;
  query: string;
  outcome: string;
  sort: TableSort<(typeof sortOptions)[number]["id"]>;
};
export const initialHistoryView: HistoryView = {
  index: 0,
  size: 25,
  query: "",
  outcome: "",
  sort: { field: "approved_at", ascending: false },
};
const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});
function date(value: string) {
  return (
    <time title="Pacific time" dateTime={value}>
      {dateTime.format(new Date(value))}
    </time>
  );
}

function SendStats({
  label,
  totals,
  children,
}: {
  label: string;
  totals?: Totals;
  children?: ReactNode;
}) {
  return (
    <section
      className="request-stats vendor-stats send-stats"
      aria-label={label}
      aria-busy={!totals}
    >
      {children}
      {metrics.map(({ id, label }) => (
        <TrendMetricCard
          key={id}
          label={label}
          value={
            totals ? (
              totals[id].toLocaleString()
            ) : (
              <Skeleton className="skeleton-stat-value" />
            )
          }
        />
      ))}
    </section>
  );
}
function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert">
      {message}{" "}
      <button className="text-button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
export function RecentSends({ open }: { open: () => void }) {
  const { state, retry } = useVendorResource(
    `${jobs}?limit=10&offset=0`,
    recentSchema,
    0,
    0,
    hasPendingRecent,
  );
  const items = state.kind === "ready" ? state.data.items : undefined;
  const link = (
    <button className="table-link send-history-link" onClick={open}>
      Bulk send history <ArrowRight size={14} aria-hidden />
    </button>
  );
  if (state.kind === "error")
    return (
      <div className="send-stats-error">
        {link}
        <LoadError message="Send counts unavailable." retry={retry} />
      </div>
    );
  return (
    <SendStats label="Recent bulk sends" totals={items && jobTotals(items)}>
      <div className="period-menu">
        {link}
        {items && (
          <small className="muted">
            {items.length === 0
              ? "No batches yet"
              : items.length === 1
                ? "Latest batch"
                : `Latest ${items.length} batches`}
          </small>
        )}
      </div>
    </SendStats>
  );
}

function BatchRow({
  job,
  visible,
  open,
}: {
  job: Job;
  visible: typeof columns;
  open: (id: string) => void;
}) {
  const totals = jobTotals([job]);
  return (
    <TableRow className="request-row" onClick={() => open(job.id)}>
      <TableCell className="batch-name">
        <button
          className="table-link"
          onClick={(event) => {
            event.stopPropagation();
            open(job.id);
          }}
        >
          {job.template_name}
        </button>
        <small className="muted">
          {job.event_year} · Revision {job.template_revision}
        </small>
      </TableCell>
      {visible.map(({ id }) => {
        if (id === "approved_at" || id === "last_sent_at") {
          const timestamp = job[id];
          return (
            <TableCell key={id} className="batch-time">
              {timestamp ? date(timestamp) : "—"}
            </TableCell>
          );
        }
        return (
          <TableCell
            key={id}
            className="batch-count"
            data-outcome={totals[id] ? id : undefined}
          >
            {totals[id]}
          </TableCell>
        );
      })}
    </TableRow>
  );
}

export function SendHistory({
  view,
  setView,
  open,
}: {
  view: HistoryView;
  setView: (next: HistoryView) => void;
  open: (id: string) => void;
}) {
  const { index, size, query, outcome, sort } = view;
  const columnSettings = useTableColumns(columns);
  const params = new URLSearchParams({
    limit: String(size),
    offset: String(size * index),
    sort: sort.field,
    direction: sort.ascending ? "asc" : "desc",
  });
  if (query.trim()) params.set("q", query.trim());
  if (outcome) params.set("outcome", outcome);
  const { state, retry } = useVendorResource(
    `${jobs}?${params}`,
    pageSchema,
    query.trim() ? 200 : 0,
    0,
    hasPendingPage,
  );
  const data = state.kind === "ready" ? state.data : undefined;
  const loading = state.kind === "loading";
  useEffect(() => {
    if (data && index > 0 && index * size >= data.total) {
      setView({
        ...view,
        index: Math.max(0, Math.ceil(data.total / size) - 1),
      });
    }
  }, [data, index, size, setView, view]);
  function update(changes: Partial<HistoryView>) {
    setView({ ...view, index: 0, ...changes });
  }
  return (
    <div className="list-page paginated-list-page send-history">
      {state.kind !== "error" && (
        <SendStats label="Bulk send statistics" totals={data?.totals} />
      )}
      <section
        className="card table-card workspace-table"
        aria-label="Bulk send history"
        aria-busy={loading}
      >
        <div className="table-tools table-filter-bar">
          <TableStatusFilter
            label="Filter batches by outcome"
            value={outcome}
            onChange={(outcome) => update({ outcome })}
            options={[
              { value: "", label: "All batches" },
              { value: "sent", label: "All sent" },
              { value: "failed", label: "With failures" },
              { value: "uncertain", label: "With uncertain sends" },
              { value: "pending", label: "With pending sends" },
            ]}
          />
          <label className="search-field">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="Search bulk sends"
              placeholder="Search templates or year"
              maxLength={200}
              value={query}
              onChange={(event) => update({ query: event.target.value })}
            />
          </label>
          <TableColumnsMenu
            columns={columnSettings}
            options={sortOptions}
            sort={sort}
            onSort={(sort) => update({ sort })}
          />
        </div>
        <Table aria-label="Bulk sends">
          <TableHeader>
            <TableRow>
              <TableHead className="batch-name" scope="col">
                Template name
              </TableHead>
              {columnSettings.visible.map(({ id, label }) => (
                <TableHead
                  key={id}
                  className={
                    id === "approved_at" || id === "last_sent_at"
                      ? "batch-time"
                      : "batch-count"
                  }
                  scope="col"
                >
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.items.length ? (
              data.items.map((job) => (
                <BatchRow
                  key={job.id}
                  job={job}
                  open={open}
                  visible={columnSettings.visible}
                />
              ))
            ) : (
              <TableRow>
                <TableCell
                  className="table-empty"
                  colSpan={columnSettings.visible.length + 1}
                >
                  {state.kind === "error" ? (
                    <LoadError message={state.message} retry={retry} />
                  ) : loading ? (
                    "Loading batches…"
                  ) : query.trim() || outcome ? (
                    "No matching batches."
                  ) : (
                    "No bulk sends yet."
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <TablePagination
          index={index}
          size={size}
          total={data?.total ?? 0}
          loading={loading}
          disabled={state.kind === "error"}
          summary={
            data
              ? `${data.total.toLocaleString()} ${data.total === 1 ? "batch" : "batches"}`
              : null
          }
          onPageChange={(index) => update({ index })}
          onSizeChange={(size) => update({ size })}
        />
      </section>
    </div>
  );
}
const labels = {
  sent: "Sent",
  failed: "Failed",
  uncertain: "Uncertain",
  queued: "Queued",
  claimed: "Sending",
};
const reasons: Record<string, string> = {
  eligibility_changed:
    "The recipient’s eligibility or address changed before sending.",
  template_data_unavailable: "Required template data was unavailable.",
  provider_rejected:
    "The email could not be sent. No more retries are scheduled.",
  provider_retryable: "Temporary provider error. A retry is scheduled.",
  provider_delivery_uncertain: "Gmail acceptance could not be confirmed.",
  claim_expired: "The worker did not record a result within five minutes.",
};
function reason(item: Delivery) {
  return item.error_code && item.status !== "claimed"
    ? reasons[item.error_code] || item.error_code
    : "";
}
function Message({ item, close }: { item: Delivery; close: () => void }) {
  return (
    <Modal title="Email details" wide close={close}>
      <div className="send-message">
        <strong>{item.vendor_name}</strong>
        <div>To {item.recipient}</div>
        <div>
          {labels[item.status]} · {item.attempts}{" "}
          {item.attempts === 1 ? "attempt" : "attempts"} · Updated{" "}
          {date(item.updated_at)}
        </div>
        {reason(item) && <p>{reason(item)}</p>}
        {item.status === "uncertain" && (
          <p>Check the sending mailbox before considering another send.</p>
        )}
        <small className="muted">Message-ID {item.message_id}</small>
        <hr />
        {item.body_text !== null ? (
          <>
            <small className="muted">
              {item.status === "sent"
                ? "Sent message"
                : "Last attempted message"}
            </small>
            <h3>{item.subject}</h3>
            <div className="outreach-message-preview">{item.body_text}</div>
          </>
        ) : (
          <p>
            {item.attempts === 0
              ? "No email attempt was made."
              : "No saved message is available for this attempt."}
          </p>
        )}
      </div>
    </Modal>
  );
}
export function SendDetails({ id }: { id: string }) {
  const { state, retry } = useVendorResource(
    `${jobs}/${encodeURIComponent(id)}/history`,
    historySchema,
    0,
    0,
    hasPendingJob,
  );
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  if (state.kind === "loading")
    return (
      <div className="list-page" role="status">
        Loading recipients…
      </div>
    );
  if (state.kind === "error")
    return (
      <div className="list-page">
        <LoadError message={state.message} retry={retry} />
      </div>
    );
  const { job, items } = state.data;
  const selected = items.find((item) => item.id === selectedId);
  const matches = items.filter(
    (item) =>
      (!filter ||
        (filter === "unconfirmed"
          ? item.status !== "sent"
          : item.status === filter)) &&
      `${item.vendor_name} ${item.recipient}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="list-page paginated-list-page send-history">
      <div className="batch-heading">
        <h2>{job.template_name}</h2>
        <span className="muted">
          {job.event_year} · Revision {job.template_revision} · Approved{" "}
          {date(job.approved_at)}
        </span>
      </div>
      {job.template_id === null && hasPendingJob(state.data) && (
        <BatchProgress id={job.id} />
      )}
      <SendStats label="Batch statistics" totals={jobTotals([job])} />
      {items.length !== job.intended_count && (
        <p role="alert">
          Recipient records are incomplete. Only {items.length} of{" "}
          {job.intended_count} outcomes are available.
        </p>
      )}
      <section className="card table-card workspace-table">
        <div className="table-tools table-filter-bar">
          <TableStatusFilter
            label="Filter by outcome"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "", label: "All recipients" },
              { value: "unconfirmed", label: "All except sent" },
              ...Object.entries(labels).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <label className="search-field">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="Search recipients"
              placeholder="Search vendor or email"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        <Table aria-label="Bulk send recipients">
          <TableHeader>
            <TableRow>
              {[
                "Vendor / recipient",
                "Outcome",
                "Attempts",
                "Last updated",
                "Reason",
              ].map((label) => (
                <TableHead
                  key={label}
                  scope="col"
                  className={
                    label === "Vendor / recipient" ? "batch-name" : undefined
                  }
                >
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {matches.map((item) => (
              <TableRow
                key={item.id}
                className="request-row"
                onClick={() => setSelectedId(item.id)}
              >
                <TableCell className="batch-name">
                  <button className="table-link">{item.recipient}</button>
                  <small className="muted">{item.vendor_name}</small>
                </TableCell>
                <TableCell>
                  <span className="badge" data-outcome={item.status}>
                    {labels[item.status]}
                  </span>
                </TableCell>
                <TableCell>{item.attempts}</TableCell>
                <TableCell>{date(item.updated_at)}</TableCell>
                <TableCell className="send-reason">
                  {reason(item) || "—"}
                </TableCell>
              </TableRow>
            ))}
            {!matches.length && (
              <TableRow>
                <TableCell colSpan={5} className="table-empty">
                  No matching recipients.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </section>
      {selected && (
        <Message item={selected} close={() => setSelectedId(null)} />
      )}
    </div>
  );
}
