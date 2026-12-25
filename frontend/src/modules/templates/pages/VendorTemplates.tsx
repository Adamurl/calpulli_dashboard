import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
import { useEmailEditor } from "../../outreach/useEmailEditor";
import { fetchTemplates } from "../../outreach/outreachApi";
import type { OutreachTemplate } from "../../outreach/templates";
import {
  SignaturePicker,
  VendorSignature,
  signatureOption,
  vendorDraftSchema,
} from "../../vendors/components/VendorEmailBranding";

const base = "/api/v1/mny/vendor-templates";
const templateSchema = vendorDraftSchema.extend({
  key: z.string(),
  name: z.string(),
  fields: z.array(z.string()),
  required: z.array(z.string()),
  updated_at: z.string().nullable(),
});
type VendorTemplate = z.infer<typeof templateSchema>;
const policies: Record<string, string> = {
  selection: "Staff review",
  approval: "Staff review",
  verification: "On code request",
  receipt: "On confirmation",
};

function EditVendorTemplate({
  template,
  close,
  saved,
}: {
  template: VendorTemplate;
  close: () => void;
  saved: (record: VendorTemplate) => void;
}) {
  const [subject, setSubject] = useState(template.subject);
  const [signature, setSignature] = useState(() =>
    signatureOption(template.signature),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { editor, editorContent, applyCommand } = useEmailEditor(
    "vendor-template-message",
    () => setError(""),
    saving,
  );
  useEffect(() => {
    if (editor.current) editor.current.innerHTML = template.body_html;
  }, [editor, template]);
  async function save() {
    if (!editor.current || saving) return;
    const body_html = editor.current.innerHTML;
    for (const field of template.required) {
      if (body_html.split(`{${field}}`).length !== 2) {
        setError(`Include {${field}} exactly once in the message.`);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      const response = await apiFetch(`${base}/${template.key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          body_html,
          signature: signature.fields,
          revision: template.revision,
        }),
      });
      saved(templateSchema.parse(await response.json()));
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? "Another staff member saved this template. Copy your edits, then reload the page."
          : e instanceof ApiError && e.status === 422
            ? "Check the subject and message. Use only the available fields and keep each placeholder together."
            : "Unable to save the template. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal title={template.name} close={close} busy={saving} wide>
      <div className="composer-body vendor-letter-form">
        <label className="vendor-email-field">
          <span>Subject</span>
          <div className="vendor-email-editor">
            <input
              maxLength={500}
              value={subject}
              disabled={saving}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
        </label>
        <div className="vendor-template-fields">
          <span>Insert field</span>
          {template.fields.map((field) => (
            <button
              className="button compact"
              key={field}
              disabled={saving}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand("insertText", `{${field}}`)}
            >
              {field.replaceAll("_", " ")}
              {template.required.includes(field) ? " *" : ""}
            </button>
          ))}
        </div>
        {!!template.required.length && (
          <small>* Required once in the message</small>
        )}
        <div className="vendor-email-field">
          <span id="vendor-template-message">Message</span>
          <div className="outreach-detail vendor-message">
            <div className="outreach-body-card">
              {editorContent}
              <VendorSignature signature={signature} />
            </div>
          </div>
        </div>
        <ErrorPopup
          title="Could not save template"
          message={error}
          close={() => setError("")}
        />
      </div>
      <div className="modal-footer vendor-compose-actions">
        {template.key !== "verification" && (
          <SignaturePicker value={signature} onChange={setSignature} />
        )}
        <button className="button" onClick={close} disabled={saving}>
          Cancel
        </button>
        <button
          className="button primary"
          onClick={() => void save()}
          disabled={saving || !subject.trim()}
        >
          {saving ? "Saving…" : "Save template"}
        </button>
      </div>
    </Modal>
  );
}

export function VendorTemplates({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const [items, setItems] = useState<VendorTemplate[]>([]);
  const [bulk, setBulk] = useState<OutreachTemplate[]>([]);
  const [selected, setSelected] = useState<VendorTemplate | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setError("");
    apiFetch(base, { signal })
      .then((response) => response.json())
      .then((data) => {
        if (!signal.aborted) setItems(templateSchema.array().parse(data));
      })
      .catch(() => {
        if (!signal.aborted) setError("Vendor templates could not be loaded.");
      });
    fetchTemplates(signal)
      .then((data) => {
        if (!signal.aborted) setBulk(data);
      })
      .catch(() => {
        if (!signal.aborted)
          setError("Some vendor templates could not be loaded.");
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <>
      <section
        className="card template-table-wrap vendor-templates"
        aria-label="Vendor email templates"
      >
        <ErrorPopup
          title="Vendor templates"
          message={error}
          close={() => setError("")}
          retry={() => setAttempt(attempt + 1)}
        />
        <table className="template-table">
          <thead>
            <tr>
              <th>Template</th>
              <th>Tag</th>
              <th>Subject</th>
              <th>Delivery</th>
              <th>Last edited</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.key} onClick={() => setSelected(item)}>
                <th scope="row">
                  <button className="text-button">{item.name}</button>
                </th>
                <td>
                  <span className="badge">Vendors</span>
                </td>
                <td>{item.subject}</td>
                <td>{policies[item.key] ?? "Manual"}</td>
                <td>
                  {item.updated_at
                    ? new Date(item.updated_at).toLocaleDateString()
                    : "Default"}
                </td>
              </tr>
            ))}
            {bulk.map((item) => (
              <tr key={item.id}>
                <th scope="row">
                  <a
                    className="text-button"
                    href={`/mexica-new-year/outreach/templates/${item.id}`}
                  >
                    {item.name}
                  </a>
                </th>
                <td>
                  <span className="badge">Vendors</span>
                </td>
                <td>{item.subject}</td>
                <td>Vendor outreach</td>
                <td>{item.edited}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {selected && (
        <EditVendorTemplate
          template={selected}
          close={() => setSelected(null)}
          saved={(record) => {
            setItems(
              items.map((item) => (item.key === record.key ? record : item)),
            );
            setSelected(null);
            notify("Vendor template saved.");
          }}
        />
      )}
    </>
  );
}
