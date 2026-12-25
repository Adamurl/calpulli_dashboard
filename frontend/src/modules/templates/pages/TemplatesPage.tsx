import { VendorTemplates } from "./VendorTemplates";
import { RefreshCw } from "lucide-react";
import { Skeleton } from "../../../shared/components/Skeleton";
import {
  ErrorPopup,
  Modal,
} from "../../../shared/components/WorkspacePrimitives";
import { useTemplateEditor } from "../hooks/useTemplateEditor";
function readableKey(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function LiveTemplates({
  notify,
}: {
  notify: (message: string) => void;
}) {
  const {
    templates,
    variables,
    selected,
    setSelected,
    subject,
    setSubject,
    body,
    setBody,
    readyForUse,
    setReadyForUse,
    saving,
    saveTemplate,
    error,
    clearError,
    retry,
  } = useTemplateEditor(notify);
  return (
    <div className="list-page live-templates">
      <VendorTemplates notify={notify} />
      <ErrorPopup
        title="Email templates"
        message={error}
        close={clearError}
        retry={
          templates.kind === "error"
            ? () => {
                clearError();
                retry();
              }
            : undefined
        }
      />
      {templates.kind === "error" ? (
        <section className="card data-error">
          <button className="button" onClick={retry}>
            <RefreshCw size={14} /> Try again
          </button>
        </section>
      ) : (
        <section
          className="card template-table-wrap"
          aria-label="Email templates"
          aria-busy={templates.kind === "loading"}
        >
          {templates.kind === "loading" && (
            <span className="sr-only" role="status">
              Loading email templates…
            </span>
          )}
          <table className="template-table">
            <thead>
              <tr>
                <th scope="col">Template</th>
                <th scope="col">Purpose</th>
                <th scope="col">Email policy</th>
                <th scope="col">Status</th>
                <th scope="col">Last edited</th>
              </tr>
            </thead>
            <tbody>
              {templates.kind === "loading"
                ? Array.from({ length: 6 }, (_, index) => (
                    <tr key={index} aria-hidden="true">
                      {Array.from({ length: 5 }, (_, column) => (
                        <td key={column}>
                          <Skeleton className="template-cell-skeleton" />
                        </td>
                      ))}
                    </tr>
                  ))
                : templates.data.map((template) => {
                    const workflows =
                      variables?.workflows.filter(
                        (workflow) => workflow.template_key === template.key,
                      ) ?? [];
                    const policies = [
                      ...new Set(
                        workflows.map(
                          (workflow) =>
                            ({
                              automatic: "Automatic",
                              approval_required: "Staff approval",
                              manual_only: "Manual",
                            })[workflow.sending_rule],
                        ),
                      ),
                    ];
                    const edit = () => {
                      setSelected(template);
                      setSubject(template.subject);
                      setBody(template.body_text);
                      setReadyForUse(template.ready_for_use);
                    };
                    return (
                      <tr key={template.key} onClick={edit}>
                        <th scope="row">
                          <button
                            className="text-button"
                            onClick={(event) => {
                              event.stopPropagation();
                              edit();
                            }}
                          >
                            {readableKey(template.key)}
                          </button>
                        </th>
                        <td>{template.subject}</td>
                        <td>
                          {policies.length ? policies.join(" / ") : "Manual"}
                        </td>
                        <td>
                          <span
                            className={`badge ${template.ready_for_use ? "template-active" : "template-inactive"}`}
                          >
                            {template.ready_for_use ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td>
                          <time dateTime={template.updated_at}>
                            {new Date(template.updated_at).toLocaleDateString(
                              [],
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              },
                            )}
                          </time>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </section>
      )}
      {selected && (
        <Modal
          title={`Edit ${readableKey(selected.key)}`}
          close={() => setSelected(null)}
          wide
        >
          <div className="composer-body live-template-editor">
            <label>
              Subject
              <input
                maxLength={998}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
            <label>
              Message
              <textarea
                rows={14}
                maxLength={30000}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
            <label className="template-activation">
              <input
                type="checkbox"
                checked={readyForUse}
                onChange={(event) => setReadyForUse(event.target.checked)}
              />
              Active
            </label>
          </div>
          <div className="modal-footer">
            <button className="button" onClick={() => setSelected(null)}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={saving || !subject.trim() || !body.trim()}
              onClick={() => void saveTemplate()}
            >
              {saving ? "Saving…" : "Save template"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
