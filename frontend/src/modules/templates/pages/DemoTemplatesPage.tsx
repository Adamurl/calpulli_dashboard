import { ArrowUpRight, Copy } from "lucide-react";
import { useState } from "react";
import { Modal } from "../../../shared/components/WorkspacePrimitives";
import { templates } from "../data/sampleTemplates";
export function Templates({
  useTemplate,
  notify,
}: {
  useTemplate: (subject: string, body: string) => void;
  notify: (s: string) => void;
}) {
  const [selected, setSelected] = useState<(typeof templates)[number] | null>(
      null,
    ),
    [subject, setSubject] = useState(""),
    [body, setBody] = useState("");
  return (
    <div className="list-page demo-templates-page">
      <div className="page-heading">
        <span className="pill">Reference copy · Not activated</span>
      </div>
      <section
        className="card template-table-wrap"
        aria-label="Sample templates"
      >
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
            {templates.map((template) => {
              const edit = () => {
                setSelected(template);
                setSubject(template.subject);
                setBody(template.body);
              };
              return (
                <tr key={template.name} onClick={edit}>
                  <th scope="row">
                    <button
                      className="text-button"
                      onClick={(event) => {
                        event.stopPropagation();
                        edit();
                      }}
                    >
                      {template.name}
                    </button>
                  </th>
                  <td>{template.stage}</td>
                  <td>Manual</td>
                  <td>
                    <span className="badge template-inactive">Inactive</span>
                  </td>
                  <td>Sample copy</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {selected && (
        <Modal title={selected.name} close={() => setSelected(null)} wide>
          <div className="composer-body">
            <label>
              Subject
              <input
                value={subject}
                maxLength={998}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label>
              Message
              <textarea
                rows={12}
                value={body}
                maxLength={30000}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <p className="muted">
              Choose a client in the composer and replace [Name] before
              reviewing.
            </p>
          </div>
          <div className="modal-footer">
            <button
              className="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(body);
                  notify("Template copied.");
                } catch {
                  notify(
                    "Copy unavailable. Select the template text to copy it.",
                  );
                }
              }}
            >
              <Copy size={14} />
              Copy text
            </button>
            <button
              className="button primary"
              disabled={!subject.trim() || !body.trim()}
              onClick={() => {
                useTemplate(subject, body);
                setSelected(null);
              }}
            >
              Use this template
              <ArrowUpRight size={14} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
