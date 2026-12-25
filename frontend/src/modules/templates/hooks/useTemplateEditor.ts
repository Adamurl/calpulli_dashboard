import { useEffect, useState } from "react";
import type {
  EmailTemplate,
  EmailVariableCatalog,
  LoadState,
} from "../../presentations/api/presentationApi";
import {
  errorMessage,
  fetchEmailTemplates,
  fetchEmailVariableCatalog,
  updateEmailTemplate,
} from "../../presentations/api/presentationApi";
export function useTemplateEditor(notify: (message: string) => void) {
  const [templates, setTemplates] = useState<LoadState<EmailTemplate[]>>({
    kind: "loading",
  });
  const [variables, setVariables] = useState<EmailVariableCatalog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<EmailTemplate | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [readyForUse, setReadyForUse] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setTemplates({ kind: "loading" });
    Promise.all([
      fetchEmailTemplates(controller.signal),
      fetchEmailVariableCatalog(controller.signal),
    ])
      .then(([items, catalog]) => {
        if (controller.signal.aborted) return;
        setTemplates({ kind: "ready", data: items });
        setVariables(catalog);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setError(errorMessage(error));
          setTemplates({ kind: "error", message: errorMessage(error) });
        }
      });
    return () => controller.abort();
  }, [attempt]);
  async function saveTemplate() {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const updated = await updateEmailTemplate({
        key: selected.key,
        subject,
        body_text: body,
        ready_for_use: readyForUse,
      });
      setTemplates((current) =>
        current.kind === "ready"
          ? {
              kind: "ready",
              data: current.data.map((item) =>
                item.key === updated.key ? updated : item,
              ),
            }
          : current,
      );
      setSelected(null);
      notify("Template saved.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  return {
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
    clearError: () => setError(""),
    retry: () => setAttempt((value) => value + 1),
  };
}
