import { useEmailEditor } from "./useEmailEditor";
import { EditConfirmationBar } from "../../shared/components/EditConfirmationBar";
import { beforeWorkspaceNavigation } from "../../app/navigationGuard";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover } from "@base-ui/react/popover";
import { Eye, Plus, ChevronUp, ChevronDown, Send, Search } from "lucide-react";
import { Toaster } from "../../shared/ui/toast";
import { ApiError } from "../../shared/api/apiClient";
import { errorMessage } from "../presentations/api/presentationApi";
import { signatureOption } from "../vendors/components/VendorEmailBranding";
import { EmailBody } from "./EmailBody";
import { letterAudiences } from "./outreachApi";
import { TemplateSegments, useTemplateSegments } from "./TemplateSegments";
import { BulkSendDialog } from "./BulkSendDialog";
import { LetterPreview } from "./LetterPreview";
import { ReminderTestDialog } from "./ReminderTestDialog";
import { TestEmailDialog } from "./TestEmailDialog";
import { emailFields } from "./templates";
import type { OutreachTemplate } from "./templates";
export function TemplateEditor({
  template: initialTemplate,
  update: saveTemplate,
  isNew,
  discardNew,
  headerTarget,
  openBatch,
  previous,
  next,
  hasPrevious,
  hasNext,
}: {
  openBatch: (id: string) => void;
  headerTarget?: HTMLElement | null;
  isNew: boolean;
  discardNew: () => void;
  previous: () => void;
  next: () => void;
  hasPrevious: boolean;
  hasNext: boolean;
  template: OutreachTemplate;
  update: (draft: OutreachTemplate) => Promise<OutreachTemplate>;
}) {
  const [savedTemplate, setSavedTemplate] = useState(initialTemplate);
  const [template, setTemplate] = useState(initialTemplate);
  const picker = useTemplateSegments(template.id);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  function update(patch: Partial<OutreachTemplate>) {
    setTemplate((current) => ({ ...current, ...patch }));
    setSaveError("");
  }
  const [fieldSearch, setFieldSearch] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const signature = signatureOption(template.signature);
  const { editor, applyCommand, resetEditor, formatting, editorContent } =
    useEmailEditor(
      "outreach-message-label",
      (input) => update({ body: input.innerHTML }),
      saving,
    );
  const dirty =
    isNew ||
    template.attachments.length !== savedTemplate.attachments.length ||
    template.attachments.some(
      (file, index) => file !== savedTemplate.attachments[index],
    ) ||
    JSON.stringify(template.signature) !==
      JSON.stringify(savedTemplate.signature) ||
    template.name !== savedTemplate.name ||
    template.audience !== savedTemplate.audience ||
    template.subject !== savedTemplate.subject ||
    template.body !== savedTemplate.body ||
    JSON.stringify([...template.fields].sort()) !==
      JSON.stringify([...savedTemplate.fields].sort());
  function cancelChanges() {
    if (isNew) {
      discardNew();
      return;
    }
    setTemplate(savedTemplate);
    resetEditor();
    if (editor.current) editor.current.innerHTML = savedTemplate.body;
    setSaveError("");
  }
  async function saveChanges() {
    if (saving || reading) return;
    for (const key of template.workflow?.required ?? []) {
      if (template.body.split(`{${key}}`).length !== 2) {
        setSaveError(`Include {${key}} exactly once in the message.`);
        return;
      }
    }
    setSaving(true);
    setSaveError("");
    try {
      const saved = await saveTemplate(template);
      if (isNew) picker.rememberFor(saved.id);
      setSavedTemplate(saved);
      setTemplate(saved);
      if (editor.current) editor.current.innerHTML = saved.body;
    } catch (error: unknown) {
      setSaveError(
        error instanceof ApiError && error.status === 422
          ? "Check the subject, message formatting, fields and attachments."
          : errorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (!dirty && !saving && !reading) return;
    const guard = (event: Event) => {
      if (
        saving ||
        reading ||
        !window.confirm("Discard unsaved template changes?")
      )
        event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener(beforeWorkspaceNavigation, guard);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener(beforeWorkspaceNavigation, guard);
      window.removeEventListener("beforeunload", unload);
    };
  }, [dirty, saving, reading]);
  const initialBody = useRef(template.body);
  useEffect(() => {
    if (editor.current) editor.current.innerHTML = initialBody.current;
  }, []);
  function insertVariable(key: string) {
    applyCommand("insertText", `{${key}}`);
  }
  const reminderTest =
    template.id === "booth_reminder" &&
    picker.selected &&
    !picker.selected.automatic &&
    picker.selected.member_ids.length === 1;
  const header = (
    <div className="detail-actions outreach-header-actions">
      {letterAudiences.has(template.id) && (
        <button
          disabled={saving || reading}
          className="button"
          aria-label="Preview email"
          onClick={() => setPreviewOpen(true)}
        >
          <Eye size={14} />
          <span className="outreach-test-label">Preview email</span>
        </button>
      )}
      {(!template.workflow || reminderTest) && (
        <button
          disabled={
            saving || reading || testing || (!!template.workflow && dirty)
          }
          className={reminderTest ? "button" : "button primary"}
          aria-label="Send test email"
          title="Send test email"
          onClick={() => {
            setTestOpen(true);
          }}
        >
          <Send size={14} />
          <span className="outreach-test-label">Send test email</span>
        </button>
      )}
      <div className="outreach-template-pager">
        <button
          className="icon-button"
          aria-label="Previous template"
          disabled={!hasPrevious || saving || reading}
          onClick={previous}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Next template"
          disabled={!hasNext || saving || reading}
          onClick={next}
        >
          <ChevronDown size={16} />
        </button>
      </div>
    </div>
  );
  return (
    <div className="detail-page live-detail outreach-detail">
      <Toaster />
      {headerTarget ? createPortal(header, headerTarget) : header}
      <div className="detail-grid">
        <div className="detail-main">
          <div className="detail-title">
            <div>
              <input
                className="outreach-title-input"
                aria-label="Template name"
                readOnly={!!template.workflow}
                disabled={saving || reading}
                maxLength={200}
                value={template.name}
                onChange={(event) => update({ name: event.target.value })}
              />
              {saveError && (
                <p role="alert">{saveError} Your draft is preserved.</p>
              )}
              <p className="presentation-source">
                {template.workflow && !savedTemplate.revision
                  ? "Default template"
                  : isNew
                    ? savedTemplate.edited
                    : `Last updated · ${savedTemplate.edited}`}
              </p>
            </div>
          </div>
          <section className="outreach-email-card" aria-label="Template editor">
            <div className="outreach-subject">
              <label htmlFor="outreach-subject">Subject</label>
              <input
                id="outreach-subject"
                maxLength={500}
                disabled={saving || reading}
                value={template.subject}
                placeholder="Email subject"
                onChange={(event) => update({ subject: event.target.value })}
              />
            </div>
            <div id="outreach-message-label" className="outreach-body-label">
              Body
            </div>
            <EmailBody
              formatting={formatting}
              verification={template.id === "verification"}
              signature={signature}
              onSignatureChange={(option) =>
                update({ signature: option.fields })
              }
              files={template.attachments}
              onChange={(attachments) => update({ attachments })}
              disabled={saving}
              saving={saving}
              onBusyChange={setReading}
            >
              {editorContent}
            </EmailBody>
          </section>
        </div>
        <aside className="client-sidebar outreach-sidebar">
          {letterAudiences.has(template.id) && (
            <button
              className="button primary bulk-send-button"
              disabled={
                saving || reading || dirty || testing || !picker.selected
              }
              title={
                dirty
                  ? "Save changes before sending"
                  : "Review the selected segment before sending"
              }
              onClick={() => setBulkOpen(true)}
            >
              <Send size={16} aria-hidden /> Send
            </button>
          )}
          <section aria-label="Personalization fields">
            {template.workflow ? (
              <>
                <div className="section-head">
                  <h2 className="outreach-section-title">Fields</h2>
                </div>
                <div className="outreach-field-chips">
                  {template.fields.map((key) => (
                    <button
                      key={key}
                      disabled={saving}
                      title={`Insert {${key}}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertVariable(key)}
                    >
                      {key.replaceAll("_", " ")}
                      {template.workflow?.required.includes(key) ? " *" : ""}
                    </button>
                  ))}
                </div>
                {!!template.workflow.required.length && (
                  <small>* Required once in the message</small>
                )}
              </>
            ) : (
              <Popover.Root>
                <div className="section-head">
                  <h2 className="outreach-section-title">Fields</h2>
                  <Popover.Trigger
                    disabled={saving}
                    className="icon-button"
                    aria-label="Add fields"
                  >
                    <Plus size={16} />
                  </Popover.Trigger>
                </div>
                <div
                  className="outreach-field-chips"
                  aria-label="Selected variables"
                >
                  {emailFields
                    .filter((field) => template.fields.includes(field.key))
                    .map((field) => (
                      <button
                        key={field.key}
                        disabled={saving}
                        title={`Insert {${field.key}}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertVariable(field.key)}
                      >
                        {field.label}
                      </button>
                    ))}
                  {!template.fields.length && (
                    <Popover.Trigger
                      disabled={saving}
                      className="outreach-add-fields"
                    >
                      <Plus size={12} /> Add fields
                    </Popover.Trigger>
                  )}
                </div>
                <Popover.Portal>
                  <Popover.Positioner
                    side="bottom"
                    align="start"
                    sideOffset={8}
                  >
                    <Popover.Popup className="outreach-fields-popover">
                      <h3>Fields</h3>
                      <label className="search-field">
                        <Search size={14} />
                        <input
                          aria-label="Search email fields"
                          placeholder="Search fields"
                          value={fieldSearch}
                          onChange={(event) =>
                            setFieldSearch(event.target.value)
                          }
                        />
                      </label>
                      <div className="outreach-fields">
                        {emailFields
                          .filter((field) =>
                            field.label
                              .toLowerCase()
                              .includes(fieldSearch.toLowerCase()),
                          )
                          .map((field) => (
                            <label key={field.key}>
                              <input
                                type="checkbox"
                                disabled={saving}
                                checked={template.fields.includes(field.key)}
                                onChange={(event) =>
                                  update({
                                    fields: event.target.checked
                                      ? [...template.fields, field.key]
                                      : template.fields.filter(
                                          (key) => key !== field.key,
                                        ),
                                  })
                                }
                              />
                              {field.label}
                            </label>
                          ))}
                        {!emailFields.some((field) =>
                          field.label
                            .toLowerCase()
                            .includes(fieldSearch.toLowerCase()),
                        ) && <p>No matching fields.</p>}
                      </div>
                    </Popover.Popup>
                  </Popover.Positioner>
                </Popover.Portal>
              </Popover.Root>
            )}
          </section>
          <TemplateSegments
            picker={picker}
            disabled={saving || reading}
            workflow={!!template.workflow}
          />
        </aside>
      </div>
      {dirty && (
        <EditConfirmationBar
          message="Unsaved template changes"
          saving={saving || reading}
          saveDisabled={
            !template.name.trim() ||
            !template.subject.trim() ||
            !template.body.trim()
          }
          onCancel={cancelChanges}
          onSave={() => void saveChanges()}
        />
      )}
      {previewOpen && (
        <LetterPreview
          segmentId={picker.id}
          segmentName={picker.selected?.name}
          template={template}
          dirty={dirty}
          close={() => setPreviewOpen(false)}
        />
      )}
      {bulkOpen && picker.selected && (
        <BulkSendDialog
          template={savedTemplate}
          segment={picker.selected}
          openTest={
            reminderTest
              ? () => {
                  setBulkOpen(false);
                  setTestOpen(true);
                }
              : undefined
          }
          close={() => setBulkOpen(false)}
          openBatch={openBatch}
        />
      )}
      {testOpen && reminderTest && (
        <ReminderTestDialog
          template={savedTemplate}
          setTesting={setTesting}
          segmentId={picker.id}
          close={() => setTestOpen(false)}
        />
      )}
      {testOpen && !template.workflow && (
        <TestEmailDialog
          segmentContacts={picker.id ? picker.contacts : undefined}
          template={template}
          dirty={dirty}
          close={() => setTestOpen(false)}
        />
      )}
    </div>
  );
}
