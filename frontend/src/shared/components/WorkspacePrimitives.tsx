import { X, Circle, Check, ChevronDown } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { statusLabels } from "../../modules/presentations/types";
import type { Inquiry } from "../../modules/presentations/types";
export function Badge({ status }: { status: Inquiry["status"] }) {
  return (
    <span className={`badge ${status}`}>
      <Circle size={8} />
      {statusLabels[status]}
    </span>
  );
}
export function Avatar({
  name,
  small = false,
}: {
  name: string;
  small?: boolean;
}) {
  return (
    <span className={`avatar ${small ? "small" : ""}`}>
      {name
        .trim()
        .split(/\s+/)
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()}
    </span>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <Check size={28} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function ModalHeader({
  title,
  close,
  busy,
  closeLabel = "Close dialog",
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  closeLabel?: string;
}) {
  return (
    <div className="modal-head">
      <h2>{title}</h2>
      <button
        type="button"
        className="icon-button"
        onClick={close}
        disabled={busy}
        aria-label={closeLabel}
      >
        <X size={18} />
      </button>
    </div>
  );
}

export function Modal({
  title,
  children,
  close,
  wide = false,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "modal wide" : "modal"}
      aria-label={title}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else close();
      }}
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) close();
      }}
    >
      <ModalHeader title={title} close={close} busy={busy} />
      {children}
    </dialog>
  );
}
export function SelectLabel({ children }: { children: ReactNode }) {
  return (
    <span className="select-label">
      {children}
      <ChevronDown size={12} />
    </span>
  );
}

export function ErrorPopup({
  title,
  message,
  close,
  retry,
}: {
  title: string;
  message: string;
  close: () => void;
  retry?: () => void;
}) {
  if (!message) return null;
  return (
    <Modal title={title} close={close}>
      <div className="composer-body">
        <p role="alert">{message}</p>
      </div>
      <div className="modal-footer">
        <button
          type="button"
          className={retry ? "button" : "button primary"}
          onClick={close}
        >
          Dismiss
        </button>
        {retry && (
          <button type="button" className="button primary" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    </Modal>
  );
}
