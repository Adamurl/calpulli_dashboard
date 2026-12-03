import { Toast } from "@base-ui/react/toast";
import { Check, X } from "lucide-react";

export const toast = Toast.createToastManager<Record<string, never>>();

function ToastList() {
  const { toasts } = Toast.useToastManager<Record<string, never>>();
  return (
    <Toast.Portal>
      <Toast.Viewport className="workspace-toast-viewport">
        {toasts.map((item) => (
          <Toast.Root key={item.id} toast={item} className="workspace-toast">
            <Check size={16} aria-hidden="true" />
            <Toast.Content>
              <Toast.Title>{item.title}</Toast.Title>
            </Toast.Content>
            <Toast.Close
              className="icon-button"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </Toast.Close>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export function Toaster() {
  return (
    <Toast.Provider toastManager={toast}>
      <ToastList />
    </Toast.Provider>
  );
}
