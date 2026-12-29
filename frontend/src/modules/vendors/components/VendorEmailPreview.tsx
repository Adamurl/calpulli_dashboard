import { Skeleton } from "../../../shared/components/Skeleton";
import { AttachmentGroup } from "../../../shared/ui/attachment";
import type { TemplateFile } from "../../outreach/attachmentFiles";
import { FileCard } from "../../outreach/EmailBody";
import {
  VendorSignature,
  vendorDraftSchema,
  signatureOption,
  type SignatureOption,
} from "./VendorEmailBranding";

export function VendorEmailPreview({
  email,
  draft,
  files = [],
  showTitle = true,
}: {
  email: string | null;
  draft: {
    subject: string;
    body_html: string;
    signature: SignatureOption["fields"];
    attachment_names?: string[];
  };
  files?: TemplateFile[];
  showTitle?: boolean;
}) {
  const names = files.length
    ? files.map((file) => file.name)
    : (draft.attachment_names ?? []);
  return (
    <>
      {showTitle && <h3 className="vendor-preview-title">Email preview</h3>}
      <div
        className="vendor-selection-preview"
        role="group"
        aria-label="Email preview"
      >
        <p>
          <strong>To:</strong> {email}
        </p>
        <p>
          <strong>Subject:</strong> {draft.subject}
        </p>
        <div
          className="outreach-message-preview"
          dangerouslySetInnerHTML={{ __html: draft.body_html }}
        />
        <VendorSignature signature={signatureOption(draft.signature)} />
      </div>
      {!!names.length && (
        <div className="template-attachments">
          <AttachmentGroup role="group" aria-label="Attachments">
            {names.map((name, i) => (
              <FileCard key={i} file={files[i]} name={name} />
            ))}
          </AttachmentGroup>
        </div>
      )}
    </>
  );
}

export function VendorPreviewSkeleton({
  showTitle = true,
}: {
  showTitle?: boolean;
}) {
  return (
    <div className="vendor-access-skeleton" aria-busy="true">
      {showTitle && (
        <Skeleton
          className="vendor-preview-title"
          style={{ width: 100, height: 16 }}
        />
      )}
      <div className="vendor-selection-preview">
        {[175, 245, 95, 415, 155, 500, 175].map((width, index) => (
          <Skeleton key={index} style={{ width }} />
        ))}
        <Skeleton className="vendor-access-logo-placeholder" />
        <Skeleton style={{ width: 225 }} />
        <Skeleton style={{ width: 195 }} />
        <Skeleton style={{ width: 170 }} />
      </div>
    </div>
  );
}

const sentPreviewSchema = vendorDraftSchema.pick({
  body_html: true,
  signature: true,
  attachment_names: true,
});

export function SentEmail({ details }: { details: Record<string, unknown> }) {
  const preview = sentPreviewSchema.safeParse(details.preview);
  if (preview.success) {
    return (
      <VendorEmailPreview
        email={String(details.recipient ?? "")}
        draft={{ ...preview.data, subject: String(details.subject ?? "") }}
        showTitle={false}
      />
    );
  }
  if (typeof details.body_text === "string") {
    return (
      <div className="vendor-selection-preview">
        <p>
          <strong>To:</strong> {String(details.recipient ?? "")}
        </p>
        <p>
          <strong>Subject:</strong> {String(details.subject ?? "")}
        </p>
        <p style={{ whiteSpace: "pre-wrap" }}>{details.body_text}</p>
      </div>
    );
  }
  return (
    <p>
      This email was sent before its contents were saved. Check the sender’s
      Sent folder to view it.
    </p>
  );
}
