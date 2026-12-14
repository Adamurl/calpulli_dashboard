import { EmailBodySkeleton, OutreachRowsSkeleton } from "./OutreachSkeleton";
import { EditConfirmationBar } from "../../shared/components/EditConfirmationBar";
import {
  beforeWorkspaceNavigation,
  workspaceLocationChanged,
} from "../../app/navigationGuard";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover } from "@base-ui/react/popover";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  Paperclip,
  Plus,
  X,
  FileText,
  ChevronUp,
  ChevronDown,
  Send,
  Search,
} from "lucide-react";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "../../shared/ui/format-toggle-group";
import {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
} from "../../shared/ui/attachment";
import { Modal } from "../../shared/components/WorkspacePrimitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shared/table/table";
import { vendorYears } from "../../app/navigation";
import type { VendorYear } from "../../app/navigation";
import { errorMessage } from "../presentations/api/presentationApi";
import type { LoadState } from "../presentations/api/presentationApi";
import {
  fetchOutreach,
  sendOutreachTest,
  testSavedTemplate,
  renderOutreach,
  approveOutreachJob,
  fetchOutreachJob,
  fetchOutreachJobItems,
} from "./outreachApi";
import type {
  RenderedOutreach,
  OutreachJob,
  OutreachJobItem,
} from "./outreachApi";
import type { OutreachData } from "./outreachApi";
import { emailFields } from "./templates";
import type { OutreachTemplate } from "./templates";
export function TemplateEditor({
  template: initialTemplate,
  update: saveTemplate,
  isNew,
  discardNew,
  headerTarget,
  previous,
  next,
  hasPrevious,
  hasNext,
}: {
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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  function update(patch: Partial<OutreachTemplate>) {
    setTemplate((current) => ({ ...current, ...patch }));
    setSaveNotice("");
    setSaveError("");
  }
  const [year, setYear] = useState<VendorYear>(2027);
  const [state, setState] = useState<LoadState<OutreachData>>({
    kind: "loading",
  });
  const [revision, setRevision] = useState(0);
  const [loadedYear, setLoadedYear] = useState<VendorYear | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fieldSearch, setFieldSearch] = useState("");
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState("");
  const [testState, setTestState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "success" | "error"; message: string }
  >({ kind: "idle" });
  const [formats, setFormats] = useState<string[]>([]);
  const savedRange = useRef<Range | null>(null);
  const [files, setFiles] = useState<{ id: string; file: File }[]>([]);
  const [review, setReview] = useState(false);
  const [previewId, setPreviewId] = useState("");
  const editor = useRef<HTMLDivElement>(null);
  const [previewResult, setPreviewResult] = useState<{
    key: string;
    state: LoadState<RenderedOutreach>;
  }>({ key: "", state: { kind: "loading" } });
  const [job, setJob] = useState<OutreachJob | null>(null);
  const [jobItems, setJobItems] = useState<OutreachJobItem[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState("");
  const approvalKey = useRef(crypto.randomUUID());
  const approvalFingerprint = useRef("");
  useEffect(() => {
    const jobId = new URLSearchParams(window.location.search).get("job");
    if (!jobId) return;
    const controller = new AbortController();
    fetchOutreachJob(jobId, controller.signal).then(
      (savedJob) => {
        if (
          !controller.signal.aborted &&
          savedJob.template_id === initialTemplate.id
        )
          setJob(savedJob);
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setBatchError(
            `Could not load batch progress. ${errorMessage(error)}`,
          );
      },
    );
    return () => controller.abort();
  }, [initialTemplate.id]);
  const dirty =
    isNew ||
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
    setFiles([]);
    setFormats([]);
    savedRange.current = null;
    if (editor.current) editor.current.innerHTML = savedTemplate.body;
    setSaveNotice("");
    setSaveError("");
  }
  async function saveChanges() {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const saved = await saveTemplate(template);
      setSavedTemplate(saved);
      setTemplate(saved);
      if (editor.current) editor.current.innerHTML = saved.body;
      setSaveNotice("Template saved.");
    } catch (error: unknown) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (!dirty && !saving && !batchBusy) return;
    const guard = (event: Event) => {
      if (
        saving ||
        batchBusy ||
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
  }, [dirty, saving, batchBusy]);
  const initialBody = useRef(template.body);
  useEffect(() => {
    if (editor.current) editor.current.innerHTML = initialBody.current;
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    setSelected(new Set());
    setReview(false);
    fetchOutreach(year, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setLoadedYear(year);
        setState({ kind: "ready", data });
        setSelected(
          new Set(
            data.candidates
              .filter((item) => item.status === "ready")
              .map((item) => item.id),
          ),
        );
      },
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setState({ kind: "error", message: errorMessage(failure) });
      },
    );
    return () => controller.abort();
  }, [year, revision]);
  const eligible =
    state.kind === "ready" && loadedYear === year
      ? state.data.candidates.filter((item) => item.status === "ready")
      : [];
  const recipients = eligible.filter((item) => selected.has(item.id));
  const recipient =
    recipients.find((item) => item.id === previewId) || recipients[0];
  const capabilities = state.kind === "ready" ? state.data.capabilities : null;
  const recipientsLoading =
    state.kind === "loading" || (state.kind === "ready" && loadedYear !== year);
  const previewKey = JSON.stringify([
    template.subject,
    template.body,
    template.fields,
    recipient?.id,
    year,
    previewRetry,
  ]);
  const preview: LoadState<RenderedOutreach> =
    previewResult.key === previewKey
      ? previewResult.state
      : { kind: "loading" };
  useEffect(() => {
    const controller = new AbortController();
    const publish = (next: LoadState<RenderedOutreach>) =>
      setPreviewResult({ key: previewKey, state: next });
    publish({ kind: "loading" });
    if (recipientsLoading || state.kind === "error")
      return () => controller.abort();
    if (!recipient || !template.subject.trim() || !template.body.trim()) {
      publish({
        kind: "error",
        message:
          "Add a subject and message and select a representative vendor to preview.",
      });
      return () => controller.abort();
    }
    const timer = window.setTimeout(() => {
      renderOutreach(template, recipient.id, year, controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) publish({ kind: "ready", data });
        },
        (error: unknown) => {
          if (!controller.signal.aborted)
            publish({
              kind: "error",
              message: `Preview unavailable. Check supported formatting, variables and missing vendor values. ${errorMessage(error)}`,
            });
        },
      );
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [previewKey, recipientsLoading, state.kind]);
  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const [current, outcomes] = await Promise.all([
          fetchOutreachJob(job.id, controller.signal),
          fetchOutreachJobItems(job.id, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          setJob(current);
          setJobItems(outcomes.items);
          setBatchError("");
        }
      } catch (error: unknown) {
        if (!controller.signal.aborted)
          setBatchError(
            `Could not refresh job progress. ${errorMessage(error)}`,
          );
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [job?.id]);
  async function approveBatch() {
    if (
      dirty ||
      saving ||
      batchBusy ||
      !capabilities?.can_send ||
      !recipients.length ||
      recipients.length > 100
    )
      return;
    setBatchBusy(true);
    setBatchError("");
    try {
      const approved = await approveOutreachJob(
        savedTemplate,
        year,
        recipients.map((item) => item.id),
        approvalKey.current,
      );
      setJob(approved);
      const url = new URL(window.location.href);
      url.searchParams.set("job", approved.id);
      window.history.replaceState({}, "", url);
      window.dispatchEvent(new Event(workspaceLocationChanged));
      setReview(false);
      setRevision((value) => value + 1);
    } catch (error: unknown) {
      setBatchError(
        `Approval could not be confirmed. Retry uses the same approval key. ${errorMessage(error)}`,
      );
    } finally {
      setBatchBusy(false);
    }
  }
  const formatTools = [
    { command: "bold", label: "Bold", Icon: Bold },
    { command: "italic", label: "Italic", Icon: Italic },
    { command: "underline", label: "Underline", Icon: Underline },
    { command: "insertUnorderedList", label: "Bulleted list", Icon: List },
    { command: "insertOrderedList", label: "Numbered list", Icon: ListOrdered },
  ];
  function rememberSelection() {
    const selection = window.getSelection();
    if (
      selection?.rangeCount &&
      selection.anchorNode &&
      editor.current?.contains(selection.anchorNode)
    ) {
      savedRange.current = selection.getRangeAt(0).cloneRange();
      setFormats(
        [
          "bold",
          "italic",
          "underline",
          "insertUnorderedList",
          "insertOrderedList",
        ].filter((command) => document.queryCommandState(command)),
      );
    }
  }
  function applyCommand(command: string, value?: string) {
    const input = editor.current;
    if (!input) return;
    const selection = window.getSelection();
    const editorHasFocus = document.activeElement === input;
    input.focus();
    if (
      !editorHasFocus &&
      savedRange.current &&
      input.contains(savedRange.current.startContainer)
    ) {
      selection?.removeAllRanges();
      selection?.addRange(savedRange.current);
    }
    document.execCommand(command, false, value);
    for (const element of input.querySelectorAll("[style], [class]")) {
      element.removeAttribute("style");
      element.removeAttribute("class");
    }
    setSaveNotice("");
    update({ body: input.innerHTML });
    rememberSelection();
  }
  async function testEmail() {
    if (!capabilities?.can_test || testState.kind === "sending") return;
    setTestState({ kind: "sending" });
    try {
      if (!recipient) throw new Error("Select a representative vendor first.");
      const target = testRecipient || capabilities.test_recipient || undefined;
      const rendered = dirty
        ? await renderOutreach(template, recipient.id, year)
        : null;
      const result = rendered
        ? await sendOutreachTest(
            rendered.subject,
            rendered.body_text,
            target,
            rendered.body_html,
          )
        : await testSavedTemplate(savedTemplate, recipient.id, year, target);
      setTestState({
        kind: "success",
        message:
          result.status === "mock"
            ? `Test simulated for ${result.recipient}. No email was delivered.`
            : `Test email sent to ${result.recipient}.`,
      });
    } catch {
      setTestState({
        kind: "error",
        message:
          "Test delivery could not be confirmed. Check the test mailbox before retrying.",
      });
    }
  }
  function addFiles(incoming: FileList | null) {
    if (!incoming) return;
    const entries = Array.from(incoming, (file) => ({
      id: crypto.randomUUID(),
      file,
    }));
    setFiles((items) => [...items, ...entries]);
  }
  function insertVariable(key: string) {
    applyCommand("insertText", `{${key}}`);
  }
  const header = (
    <div className="detail-actions outreach-header-actions">
      <button
        className="button primary"
        aria-label="Send test email"
        title="Send test email"
        onClick={() => {
          setTestRecipient(capabilities?.test_recipient || "");
          setTestState({ kind: "idle" });
          setTestOpen(true);
        }}
      >
        <Send size={14} />
        <span className="outreach-test-label">Send test email</span>
      </button>
      <div className="outreach-template-pager">
        <button
          className="icon-button"
          aria-label="Previous template"
          disabled={!hasPrevious || saving || batchBusy}
          onClick={previous}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Next template"
          disabled={!hasNext || saving || batchBusy}
          onClick={next}
        >
          <ChevronDown size={16} />
        </button>
      </div>
    </div>
  );
  return (
    <div className="detail-page live-detail outreach-detail">
      {headerTarget ? createPortal(header, headerTarget) : header}
      <div className="detail-grid">
        <div className="detail-main">
          <div className="detail-title">
            <div>
              <input
                className="outreach-title-input"
                aria-label="Template name"
                disabled={saving || batchBusy}
                maxLength={200}
                value={template.name}
                onChange={(event) => update({ name: event.target.value })}
              />
              {saveNotice && <p role="status">{saveNotice}</p>}
              {saveError && (
                <p role="alert">{saveError} Your draft is preserved.</p>
              )}
              <p className="presentation-source">
                Last updated · {savedTemplate.edited}
              </p>
            </div>
          </div>
          <section className="outreach-email-card" aria-label="Template editor">
            <div className="outreach-subject">
              <label htmlFor="outreach-subject">Subject</label>
              <input
                id="outreach-subject"
                maxLength={500}
                disabled={saving || batchBusy}
                value={template.subject}
                placeholder="Email subject"
                onChange={(event) => update({ subject: event.target.value })}
              />
            </div>
            <div id="outreach-message-label" className="outreach-body-label">
              Body
            </div>
            <div className="outreach-body-card">
              <div className="outreach-toolbar">
                <ToggleGroup
                  multiple
                  value={formats}
                  onValueChange={() => {}}
                  aria-label="Text formatting"
                >
                  {formatTools.slice(0, 3).map(({ command, label, Icon }) => (
                    <ToggleGroupItem
                      key={command}
                      value={command}
                      aria-label={label}
                      title={label}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyCommand(command)}
                    >
                      <Icon size={16} />
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span
                  className="outreach-toolbar-separator"
                  aria-hidden="true"
                />
                <div
                  className="outreach-list-tools"
                  role="group"
                  aria-label="Lists and indentation"
                >
                  <ToggleGroup
                    multiple
                    value={formats}
                    onValueChange={() => {}}
                    aria-label="List formatting"
                  >
                    {formatTools.slice(3).map(({ command, label, Icon }) => (
                      <ToggleGroupItem
                        key={command}
                        value={command}
                        aria-label={label}
                        title={label}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => applyCommand(command)}
                      >
                        <Icon size={16} />
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <button
                    className="icon-button"
                    aria-label="Decrease indent"
                    title="Decrease indent"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyCommand("outdent")}
                  >
                    <IndentDecrease size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Increase indent"
                    title="Increase indent"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyCommand("indent")}
                  >
                    <IndentIncrease size={16} />
                  </button>
                </div>
                <span
                  className="outreach-toolbar-separator"
                  aria-hidden="true"
                />
                <button
                  className="icon-button"
                  aria-label="Add attachments"
                  title="Add attachments"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setAttachmentsOpen(true)}
                >
                  <Paperclip size={16} />
                </button>
              </div>
              <div
                ref={editor}
                className="outreach-rich-editor"
                contentEditable={!saving && !batchBusy}
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-labelledby="outreach-message-label"
                onMouseUp={rememberSelection}
                onKeyUp={rememberSelection}
                onInput={(event) => {
                  update({ body: event.currentTarget.innerHTML });
                  rememberSelection();
                }}
                onPaste={(event) => {
                  event.preventDefault();
                  applyCommand(
                    "insertText",
                    event.clipboardData.getData("text/plain"),
                  );
                }}
                onDrop={(event) => event.preventDefault()}
              />
              {files.length > 0 && (
                <AttachmentGroup
                  className="outreach-attachments"
                  aria-label="Selected attachments"
                >
                  {files.map(({ id, file }) => (
                    <Attachment key={id} size="sm">
                      <AttachmentMedia>
                        <FileText size={18} />
                      </AttachmentMedia>
                      <AttachmentContent>
                        <AttachmentTitle>{file.name}</AttachmentTitle>
                        <AttachmentDescription>
                          {Math.ceil(file.size / 1024)} KB · Local only
                        </AttachmentDescription>
                      </AttachmentContent>
                      <AttachmentActions>
                        <AttachmentAction
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setFiles((items) =>
                              items.filter((item) => item.id !== id),
                            )
                          }
                        >
                          <X size={14} />
                        </AttachmentAction>
                      </AttachmentActions>
                    </Attachment>
                  ))}
                </AttachmentGroup>
              )}
            </div>
          </section>
          <section
            className="card outreach-preview"
            aria-label="Email preview"
            aria-busy={
              state.kind !== "error" &&
              (recipientsLoading || preview.kind === "loading")
            }
          >
            <h3 className="outreach-section-title">Email preview</h3>
            <label>
              Preview recipient
              <select
                value={recipient?.id || ""}
                disabled={recipientsLoading || !recipients.length}
                onChange={(event) => setPreviewId(event.target.value)}
              >
                {!recipients.length && (
                  <option value="">
                    {recipientsLoading
                      ? "Loading recipients…"
                      : "No selected recipients"}
                  </option>
                )}
                {recipients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.email}
                  </option>
                ))}
              </select>
            </label>
            {!recipientsLoading && (
              <p>To: {recipient?.email || "No recipient selected"}</p>
            )}
            {state.kind === "error" ? (
              <p>Preview is available after eligible recipients load.</p>
            ) : recipientsLoading || preview.kind === "loading" ? (
              <>
                <span className="sr-only" role="status">
                  Rendering preview…
                </span>
                <EmailBodySkeleton />
              </>
            ) : preview.kind === "error" ? (
              <div>
                <p role="alert">{preview.message}</p>
                {recipient &&
                  template.subject.trim() &&
                  template.body.trim() && (
                    <button
                      className="button"
                      onClick={() => setPreviewRetry((value) => value + 1)}
                    >
                      Retry preview
                    </button>
                  )}
              </div>
            ) : (
              <>
                <h4>{preview.data.subject}</h4>
                <div
                  className="outreach-message-preview"
                  dangerouslySetInnerHTML={{ __html: preview.data.body_html }}
                />
              </>
            )}
          </section>
          <section
            className="card outreach-recipients"
            aria-label="Eligible recipients"
            aria-busy={recipientsLoading}
          >
            <div className="outreach-heading">
              <div>
                <h3 className="outreach-section-title">Eligible recipients</h3>
                <p>
                  Past vendors without a current application. Only vendors ready
                  for an invitation are included.
                </p>
              </div>
              <label>
                Event year
                <select
                  value={year}
                  onChange={(event) => {
                    const next = vendorYears.find(
                      (value) => String(value) === event.target.value,
                    );
                    if (next) setYear(next);
                  }}
                >
                  {vendorYears
                    .filter((value) => value !== 9999)
                    .map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                </select>
              </label>
            </div>
            {state.kind === "error" ? (
              <>
                <p role="alert">{state.message}</p>
                <button
                  className="button"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  Try again
                </button>
              </>
            ) : recipientsLoading ? (
              <>
                <span className="sr-only" role="status">
                  Loading eligible recipients…
                </span>
                <Table aria-label="Loading eligible recipients">
                  <TableBody>
                    <OutreachRowsSkeleton columns={4} />
                  </TableBody>
                </Table>
              </>
            ) : (
              <>
                <p>
                  {recipients.length} of {eligible.length} recipients selected
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <input
                          aria-label="Select all eligible recipients"
                          type="checkbox"
                          checked={
                            eligible.length > 0 &&
                            selected.size === eligible.length
                          }
                          disabled={!eligible.length}
                          onChange={(event) =>
                            setSelected(
                              new Set(
                                event.target.checked
                                  ? eligible.map((item) => item.id)
                                  : [],
                              ),
                            )
                          }
                        />
                      </TableHead>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Contact name</TableHead>
                      <TableHead>Recipient email</TableHead>
                      <TableHead>Previous event</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {eligible.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <input
                            aria-label={`Select ${item.email}`}
                            type="checkbox"
                            checked={selected.has(item.id)}
                            onChange={(event) =>
                              setSelected((current) => {
                                const next = new Set(current);
                                if (event.target.checked) next.add(item.id);
                                else next.delete(item.id);
                                return next;
                              })
                            }
                          />
                        </TableCell>
                        <TableCell>
                          {item.business_name || "Unnamed vendor"}
                        </TableCell>
                        <TableCell>{item.contact_name || "—"}</TableCell>
                        <TableCell>{item.email}</TableCell>
                        <TableCell>{item.previous_event_year}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {!eligible.length && <p>No eligible past vendors found.</p>}
              </>
            )}
            <button
              className="button primary"
              disabled={!recipients.length}
              onClick={() => {
                const fingerprint = JSON.stringify([
                  savedTemplate.id,
                  savedTemplate.revision,
                  year,
                  recipients.map((item) => item.id).sort(),
                ]);
                if (approvalFingerprint.current !== fingerprint) {
                  approvalKey.current = crypto.randomUUID();
                  approvalFingerprint.current = fingerprint;
                }
                setBatchError("");
                setReview(true);
              }}
            >
              Review selected recipients
            </button>
          </section>
        </div>
        <aside className="client-sidebar outreach-sidebar">
          <section aria-label="Personalization fields">
            <Popover.Root>
              <div className="section-head">
                <h2 className="outreach-section-title">Fields</h2>
                <Popover.Trigger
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
                      title={`Insert {${field.key}}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertVariable(field.key)}
                    >
                      {field.label}
                    </button>
                  ))}
                {!template.fields.length && (
                  <Popover.Trigger className="outreach-add-fields">
                    <Plus size={12} /> Add fields
                  </Popover.Trigger>
                )}
              </div>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={8}>
                  <Popover.Popup className="outreach-fields-popover">
                    <h3>Fields</h3>
                    <label className="search-field">
                      <Search size={14} />
                      <input
                        aria-label="Search email fields"
                        placeholder="Search fields"
                        value={fieldSearch}
                        onChange={(event) => setFieldSearch(event.target.value)}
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
            <p className="muted">
              Click a field to insert it into the email. Money owed and spot
              assignment are unavailable in eligibility data.
            </p>
          </section>
          <section>
            <h2 className="outreach-section-title">Template storage</h2>
            <p>
              Only Save stores template changes. Previewing and testing do not
              save. Batch approval uses the saved revision.
            </p>
            <p>
              Attachments stay on this device and are not delivered with tests.
            </p>
          </section>
        </aside>
      </div>
      {dirty && (
        <EditConfirmationBar
          message="Unsaved template changes"
          saving={saving}
          saveDisabled={
            !template.name.trim() ||
            !template.subject.trim() ||
            !template.body.trim() ||
            batchBusy
          }
          onCancel={cancelChanges}
          onSave={() => void saveChanges()}
        />
      )}
      {!job && batchError && <p role="alert">{batchError}</p>}
      {job && (
        <section className="card" aria-label="Batch progress">
          <h3>Batch progress</h3>
          <p>
            Saved revision {job.template_revision} · {job.intended_count}{" "}
            intended recipients · {job.status}
          </p>
          <p>
            {job.counts.queued} queued · {job.counts.claimed} in progress ·{" "}
            {job.counts.sent} sent · {job.counts.failed} failed ·{" "}
            {job.counts.uncertain} uncertain
          </p>
          {batchError && <p role="alert">{batchError}</p>}
          {job.counts.uncertain > 0 && (
            <p>
              Uncertain delivery needs mailbox reconciliation before any
              recovery. Do not approve a replacement batch.
            </p>
          )}
          <ul>
            {jobItems.map((item) => (
              <li key={item.id}>
                Vendor {item.vendor_id} · {item.status}
                {item.error_code ? ` · ${item.error_code}` : ""}
              </li>
            ))}
          </ul>
          {job.intended_count > jobItems.length && (
            <p>Showing the first {jobItems.length} outcomes.</p>
          )}
        </section>
      )}
      {attachmentsOpen && (
        <Modal title="Add attachments" close={() => setAttachmentsOpen(false)}>
          <div className="composer-body">
            <section
              className="outreach-drop-zone"
              aria-label="Attachment drop zone"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                addFiles(event.dataTransfer.files);
              }}
            >
              <Paperclip size={24} />
              <p>Drop files here or choose files</p>
              <label>
                Attachments
                <input
                  type="file"
                  multiple
                  onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              <p>Local preview only. Files are never uploaded or delivered.</p>
            </section>
          </div>
          <div className="modal-footer">
            <button
              className="button primary"
              onClick={() => setAttachmentsOpen(false)}
            >
              Done
            </button>
          </div>
        </Modal>
      )}
      {testOpen && (
        <Modal
          title="Send test email"
          close={() => setTestOpen(false)}
          busy={testState.kind === "sending"}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void testEmail();
            }}
          >
            <div className="composer-body">
              <label>
                Test recipient
                <input
                  type="email"
                  required
                  value={testRecipient}
                  disabled={
                    !capabilities?.can_choose_test_recipient ||
                    testState.kind === "sending"
                  }
                  onChange={(event) => setTestRecipient(event.target.value)}
                />
              </label>
              <p>
                {dirty
                  ? "This tests the unsaved draft without saving it."
                  : `This tests saved revision ${savedTemplate.revision}.`}{" "}
                The server renders the selected vendor with a plain-text
                fallback. Attachments are excluded.
              </p>
              {!capabilities?.can_choose_test_recipient && (
                <p>
                  Server test mode restricts delivery to the configured address.
                </p>
              )}
              {!capabilities?.can_test && (
                <p>
                  Test delivery is unavailable. Configure a test recipient and
                  email provider.
                </p>
              )}
              {testState.kind === "success" && (
                <p role="status">{testState.message}</p>
              )}
              {testState.kind === "error" && (
                <p role="alert">{testState.message}</p>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="button"
                disabled={testState.kind === "sending"}
                onClick={() => setTestOpen(false)}
              >
                Close
              </button>
              <button
                className="button primary"
                type="submit"
                disabled={
                  !capabilities?.can_test ||
                  !recipient ||
                  preview.kind !== "ready" ||
                  !template.subject.trim() ||
                  !editor.current?.innerText.trim() ||
                  !testRecipient ||
                  testState.kind === "sending"
                }
              >
                {testState.kind === "sending" ? "Sending…" : "Send test"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {review && (
        <Modal
          title="Review selected recipients"
          close={() => setReview(false)}
          busy={batchBusy}
        >
          <div className="composer-body">
            <p>
              {recipients.length} selected recipients for {year}
            </p>
            <ul>
              {recipients.map((item) => (
                <li key={item.id}>
                  {item.business_name || item.contact_name || "Vendor"} ·{" "}
                  {item.email}
                </li>
              ))}
            </ul>
            <p>
              Template {savedTemplate.name}, revision {savedTemplate.revision}.
              Provider mode {capabilities?.delivery_mode || "unavailable"}.
            </p>
            <p>
              Approval queues these recipients for the worker. The server
              rechecks eligibility before delivery. Attachments are excluded.
            </p>
            {dirty && (
              <p role="alert">
                Save or cancel your changes before approving the saved revision.
              </p>
            )}
            {!capabilities?.can_send && (
              <p>Batch delivery is unavailable in the current provider mode.</p>
            )}
            {recipients.length > 100 && (
              <p>Select at most 100 recipients per approval.</p>
            )}
            {batchError && <p role="alert">{batchError}</p>}
          </div>
          <div className="modal-footer">
            <button
              className="button"
              disabled={batchBusy}
              onClick={() => setReview(false)}
            >
              Keep editing
            </button>
            <button
              className="button primary"
              disabled={
                dirty ||
                saving ||
                batchBusy ||
                !capabilities?.can_send ||
                !recipients.length ||
                recipients.length > 100
              }
              onClick={() => void approveBatch()}
            >
              {batchBusy ? "Approving…" : "Approve batch"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
