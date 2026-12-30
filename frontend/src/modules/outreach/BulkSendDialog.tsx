import { Search } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../shared/api/apiClient";
import { Skeleton } from "../../shared/components/Skeleton";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { vendorDraftSchema } from "../vendors/components/VendorEmailBranding";
import {
  VendorEmailPreview,
  VendorPreviewSkeleton,
} from "../vendors/components/VendorEmailPreview";
import { useVendorResource } from "../vendors/hooks/useVendorResource";
import { BatchProgress } from "./BatchProgress";
import type { OutreachTemplate } from "./templates";
import "./bulkSend.css";

const previewSchema = z.object({
  revision: vendorDraftSchema.shape.revision,
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  can_send: z.boolean(),
  signature: vendorDraftSchema.shape.signature,
  attachment_names: z.array(z.string()),
  recipients: z.array(
    z.object({
      id: z.guid(),
      name: z.string(),
      email: z.string(),
      subject: z.string(),
      body_html: z.string(),
    }),
  ),
});
const jobSchema = z.object({
  id: z.guid(),
  intended_count: z.number().int().positive(),
});
type Approval =
  | { stage: "review" | "submitting" }
  | { stage: "blocked"; message: string }
  | { stage: "started"; job: z.infer<typeof jobSchema> };

export function BulkSendDialog({
  template,
  segment,
  close,
  openBatch,
  openTest,
}: {
  openTest?: () => void;
  template: OutreachTemplate;
  segment: { id: string; name: string };
  close: () => void;
  openBatch: (id: string) => void;
}) {
  const base = `/api/v1/mny/vendor-templates/${template.id}` as const;
  const { state } = useVendorResource(
    `${base}/bulk-preview?segment_id=${encodeURIComponent(segment.id)}`,
    previewSchema,
  );
  const [approval, setApproval] = useState<Approval>({ stage: "review" });
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const loading = state.kind === "loading";
  const preview = state.kind === "ready" ? state.data : undefined;
  const count = preview?.recipients.length ?? 0;
  const search = query.trim().toLowerCase();
  const matches =
    preview?.recipients.filter(
      ({ name, email }) =>
        name.toLowerCase().includes(search) ||
        email.toLowerCase().includes(search),
    ) ?? [];
  const recipient = matches.find((row) => row.id === selected) ?? matches[0];
  const busy = approval.stage === "submitting";
  function reviewProblem() {
    if (approval.stage === "blocked") return approval.message;
    if (state.kind === "error") return state.message;
    if (!preview) return "";
    if (
      preview.revision !== template.revision ||
      preview.attachment_names.length !== template.attachments.length ||
      preview.attachment_names.some(
        (name, i) => template.attachments[i].name !== name,
      )
    )
      return "The template or attachments changed. Reload before reviewing this send.";
    if (!count) return "No eligible recipients in this segment.";
    if (count > 100)
      return "Choose a smaller segment of up to 100 eligible recipients.";
    if (!preview.can_send)
      return "Live sending is unavailable. Check Gmail and test mode.";
    return "";
  }
  const problem = reviewProblem();

  async function confirm() {
    if (!preview || !checked || problem || approval.stage !== "review") return;
    setApproval({ stage: "submitting" });
    try {
      const response = await apiFetch(`${base}/bulk-send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment_id: segment.id,
          revision: preview.revision,
          fingerprint: preview.fingerprint,
          idempotency_key: requestId,
          approved: true,
        }),
      });
      const job = jobSchema.parse(await response.json());
      setApproval({ stage: "started", job });
    } catch (error) {
      setApproval({
        stage: "blocked",
        message:
          error instanceof ApiError && error.status === 409
            ? "The template or recipient list changed, or a send already exists. Check bulk send history and review again."
            : "Couldn’t confirm the batch. Check bulk send history before trying again.",
      });
    }
  }

  if (approval.stage === "started") {
    const { job } = approval;
    return (
      <Modal title="Bulk sending has started" close={close}>
        <div className="bulk-notice">
          <p role="status">
            {job.intended_count} {job.intended_count === 1 ? "email" : "emails"}{" "}
            queued for {segment.name}.
          </p>
          <BatchProgress id={job.id} />
        </div>
        <div className="modal-footer">
          <button className="button vendor-email-action" onClick={close}>
            Close
          </button>
          <button
            className="button primary vendor-email-action"
            onClick={() => openBatch(job.id)}
          >
            View sending progress
          </button>
        </div>
      </Modal>
    );
  }
  if (
    openTest &&
    preview &&
    count === 0 &&
    preview.revision === template.revision
  ) {
    return (
      <Modal title="Review bulk email" close={close}>
        <div className="bulk-notice">
          <p>
            The vendor in <strong>{segment.name}</strong> isn’t eligible for a
            payment reminder. You can still preview a single test email.
          </p>
        </div>
        <div className="modal-footer">
          <button className="button vendor-email-action" onClick={close}>
            Cancel
          </button>
          <button
            className="button primary vendor-email-action"
            onClick={openTest}
          >
            Preview test email
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal wide title="Review bulk email" close={close} busy={busy}>
      <div className="bulk-review">
        {loading && (
          <span className="sr-only" role="status">
            Loading recipients and email preview…
          </span>
        )}
        {(loading || (preview && count > 0)) && (
          <div className="bulk-columns" aria-busy={loading}>
            <div className="workspace-table bulk-recipients">
              <div className="table-tools table-filter-bar">
                <label className="search-field">
                  <Search size={15} aria-hidden />
                  <input
                    type="search"
                    disabled={loading}
                    aria-label="Search recipients"
                    placeholder="Search vendors or emails"
                    maxLength={200}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              <Table aria-label="Recipients">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Vendor name</TableHead>
                    <TableHead scope="col">Email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading &&
                    Array.from({ length: 14 }, (_, index) => (
                      <TableRow
                        key={index}
                        aria-hidden="true"
                        className="skeleton-row"
                      >
                        <TableCell>
                          <Skeleton className="skeleton-cell" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="skeleton-cell" />
                        </TableCell>
                      </TableRow>
                    ))}
                  {matches.map((item) => (
                    <TableRow
                      key={item.id}
                      className="request-row"
                      data-state={
                        recipient?.id === item.id ? "selected" : undefined
                      }
                      onClick={() => setSelected(item.id)}
                    >
                      <TableCell>
                        <button
                          className="table-link"
                          aria-pressed={recipient?.id === item.id}
                        >
                          {item.name}
                        </button>
                      </TableCell>
                      <TableCell>{item.email}</TableCell>
                    </TableRow>
                  ))}
                  {!loading && !matches.length && (
                    <TableRow>
                      <TableCell colSpan={2} role="status">
                        No matching recipients
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            {loading && (
              <div className="bulk-email">
                <VendorPreviewSkeleton showTitle={false} />
              </div>
            )}
            {preview && recipient && (
              <div
                key={recipient.id}
                className="bulk-email"
                onClick={(event) => {
                  const link =
                    event.target instanceof Element &&
                    event.target.closest("a");
                  if (link && ["https:", "http:"].includes(link.protocol)) {
                    event.preventDefault();
                    window.open(link.href, "_blank", "noopener,noreferrer");
                  }
                }}
              >
                <VendorEmailPreview
                  showTitle={false}
                  email={recipient.email}
                  draft={{
                    ...recipient,
                    signature: preview.signature,
                    attachment_names: preview.attachment_names,
                  }}
                  files={problem ? [] : template.attachments}
                />
              </div>
            )}
          </div>
        )}
        {loading && (
          <div className="letter-review-check" aria-hidden="true">
            <Skeleton className="skeleton-checkbox" />
            <Skeleton style={{ width: "min(80%, 420px)", height: 14 }} />
          </div>
        )}
        {problem ? (
          <p role="alert">{problem}</p>
        ) : (
          preview && (
            <label className="letter-review-check">
              <input
                type="checkbox"
                disabled={busy}
                checked={checked}
                onChange={(event) => setChecked(event.target.checked)}
              />
              {template.id === "application_invitation"
                ? "I checked for other applications and verified the deadline and application link."
                : template.id === "returning_spot"
                  ? "I verified payment dates, booth sizes and previous spots."
                  : "I verified unpaid balances, the deadline and the attached guide."}
            </label>
          )
        )}
      </div>
      <div className="modal-footer">
        <button
          className="button vendor-email-action"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </button>
        <button
          className="button primary vendor-email-action"
          disabled={!checked || busy || !!problem || !recipient}
          onClick={() => void confirm()}
        >
          {busy
            ? "Starting…"
            : !count
              ? "Confirm send"
              : `Confirm send to all ${count}`}
        </button>
      </div>
    </Modal>
  );
}
