import { Toast } from "@base-ui/react/toast";
import { Check, X } from "lucide-react";
import { Spinner } from "./spinner";

export const toast = Toast.createToastManager<Record<string, never>>();

export function startEmailToast() {
  return toast.add({ title: "Sending", type: "loading", timeout: 0 });
}

export function finishEmailToast(id: string, sent: boolean, message?: string) {
  toast.update(id, {
    title: sent ? "Sent" : (message ?? "Email could not be sent"),
    type: sent ? "success" : "error",
    timeout: 5000,
  });
}

function ToastList({ top }: { top?: number }) {
  const { toasts } = Toast.useToastManager<Record<string, never>>();
  return (
    <Toast.Portal>
      <Toast.Viewport
        className="workspace-toast-viewport"
        style={top === undefined ? undefined : { top }}
      >
        {toasts.map((item) => (
          <Toast.Root
            key={item.id}
            toast={item}
            className={`workspace-toast workspace-toast-${item.type ?? "success"}`}
          >
            {item.type === "loading" ? (
              <Spinner />
            ) : (
              <span className="workspace-toast-icon">
                {item.type === "error" ? (
                  <X size={14} aria-hidden="true" />
                ) : (
                  <Check size={14} aria-hidden="true" />
                )}
              </span>
            )}
            <Toast.Content>
              <Toast.Title>{item.title}</Toast.Title>
            </Toast.Content>
            <Toast.Close
              className="icon-button"
              aria-label="Dismiss notification"
              aria-hidden={false}
            >
              <X size={14} />
            </Toast.Close>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export function Toaster({ top }: { top?: number } = {}) {
  return (
    <Toast.Provider toastManager={toast}>
      <ToastList top={top} />
    </Toast.Provider>
  );
}
