import { useRef, useState, type ReactNode } from "react";
import {
  SignaturePicker,
  VendorLogo,
  VendorSignature,
  type SignatureOption,
} from "../vendors/components/VendorEmailBranding";
import { PdfCover } from "./PdfCover";
import { DocumentLibrary } from "./DocumentLibrary";
import { FileText, Paperclip, X } from "lucide-react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "../../shared/ui/attachment";
import { Spinner } from "../../shared/ui/spinner";
import "./templateAttachments.css";

import {
  fileSize,
  extension,
  byteSize,
  thumbnail,
  type TemplateFile,
} from "./attachmentFiles";

export function EmailBody({
  children,
  formatting,
  signature,
  onSignatureChange,
  verification = false,
  templateNames = [],
  templateFiles = [],
  reservedBytes = 0,
  files,
  onChange,
  disabled,
  saving,
  onBusyChange,
}: {
  children: ReactNode;
  formatting?: { text: ReactNode; link: ReactNode; lists: ReactNode };
  signature: SignatureOption;
  onSignatureChange?: (signature: SignatureOption) => void;
  verification?: boolean;
  templateNames?: string[];
  templateFiles?: TemplateFile[];
  reservedBytes?: number;
  files: TemplateFile[];
  onChange: (files: TemplateFile[]) => void;
  disabled: boolean;
  saving: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const [incoming, setIncoming] = useState<File[] | null>(null);
  const cards = useRef<HTMLDivElement>(null);
  const busy = disabled || saving;
  return (
    <div
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (!busy && incoming === null && event.dataTransfer.files.length)
          setIncoming(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="outreach-body-card">
        <div className="outreach-toolbar">
          {formatting?.text}
          {formatting && (
            <span className="outreach-toolbar-separator" aria-hidden="true" />
          )}
          <div className="outreach-link-tools">
            {formatting?.link}
            <button
              type="button"
              className="icon-button"
              title="Add attachments"
              aria-label="Add attachments"
              disabled={busy}
              onClick={() => setIncoming([])}
            >
              <Paperclip size={15} aria-hidden="true" />
            </button>
          </div>
          {formatting && (
            <span className="outreach-toolbar-separator" aria-hidden="true" />
          )}
          {formatting?.lists}
          {onSignatureChange && (
            <>
              <span className="outreach-toolbar-separator" aria-hidden="true" />
              <SignaturePicker
                value={signature}
                onChange={onSignatureChange}
                disabled={busy}
              />
            </>
          )}
        </div>
        {verification && <VendorLogo />}
        {children}
        <VendorSignature signature={signature} hideLogo={verification} />
      </div>
      {incoming && (
        <DocumentLibrary
          initial={files}
          incoming={incoming}
          templateNames={templateNames}
          reservedBytes={reservedBytes}
          onBusyChange={onBusyChange}
          close={() => setIncoming(null)}
          done={(next) => {
            onChange(next);
            setIncoming(null);
            requestAnimationFrame(() =>
              cards.current?.scrollIntoView({ block: "nearest" }),
            );
          }}
        />
      )}
      {(!!files.length || !!templateNames.length) && (
        <div className="template-attachments">
          <AttachmentGroup
            ref={cards}
            aria-label="Selected attachments"
            role="group"
            aria-live="polite"
          >
            {templateNames.map((name, index) => (
              <FileCard
                key={`template-${index}`}
                name={name}
                file={templateFiles[index]}
              />
            ))}
            {files.map((file, index) => (
              <FileCard
                key={`${index}-${file.name}`}
                name={file.name}
                file={file}
                saving={saving}
                busy={busy}
                remove={() => onChange(files.filter((_, i) => i !== index))}
              />
            ))}
          </AttachmentGroup>
        </div>
      )}
    </div>
  );
}

export function FileCard({
  name,
  file,
  saving,
  busy,
  remove,
}: {
  name: string;
  file?: TemplateFile;
  saving?: boolean;
  busy?: boolean;
  remove?: () => void;
}) {
  const image = file && thumbnail(file);
  const type = extension(name).toUpperCase();
  const pdf = type === "PDF";
  const vertical = pdf || !!image;
  return (
    <Attachment
      size={vertical ? "default" : "sm"}
      orientation={vertical ? "vertical" : "horizontal"}
      state={saving ? "uploading" : "done"}
    >
      <AttachmentMedia variant={vertical ? "image" : "icon"}>
        {pdf ? (
          <PdfCover data={file?.content_base64} />
        ) : image ? (
          <img alt="" src={image} />
        ) : saving ? (
          <Spinner />
        ) : (
          <FileText />
        )}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle title={name}>{name}</AttachmentTitle>
        <AttachmentDescription>
          {!remove || !file
            ? "From template"
            : saving
              ? "Uploading…"
              : `${type} · ${fileSize(byteSize(file))}`}
        </AttachmentDescription>
      </AttachmentContent>
      {remove && (
        <AttachmentActions>
          <AttachmentAction
            type="button"
            title={`Remove ${name}`}
            aria-label={`Remove ${name}`}
            disabled={busy}
            onClick={remove}
          >
            <X />
          </AttachmentAction>
        </AttachmentActions>
      )}
    </Attachment>
  );
}
