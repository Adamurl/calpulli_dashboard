import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export function EditConfirmationBar({
  message,
  detail,
  cancelLabel = "Cancel",
  saving,
  saveDisabled = false,
  onCancel,
  onSave,
}: {
  message: string;
  detail?: ReactNode;
  cancelLabel?: string;
  saving: boolean;
  saveDisabled?: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  return createPortal(
    <div
      className="vendor-unsaved-bar"
      role="region"
      aria-label="Unsaved changes"
    >
      <span role="status">{message}</span>
      {detail}
      <button className="vendor-discard" disabled={saving} onClick={onCancel}>
        {cancelLabel}
      </button>
      <button
        className="vendor-save"
        disabled={saving || saveDisabled}
        onClick={onSave}
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </div>,
    document.body,
  );
}
