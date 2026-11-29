"use client";

import { toast } from "sonner";

interface ConfirmActionOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export function confirmAction({
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = true,
}: ConfirmActionOptions): Promise<boolean> {
  return new Promise((resolve) => {
    toast.custom(
      (toastId) => {
        const finish = (confirmed: boolean) => {
          toast.dismiss(toastId);
          resolve(confirmed);
        };

        return (
          <div
            role="alertdialog"
            aria-label={title}
            style={{
              width: "min(420px, calc(100vw - 32px))",
              border: "1px solid #e3e8e1",
              borderRadius: "10px",
              background: "#fffefa",
              boxShadow: "0 16px 44px rgba(35, 45, 41, 0.20)",
              padding: "18px",
              color: "#232d29",
              fontFamily: "var(--font-ui, sans-serif)",
            }}
          >
            <strong style={{ display: "block", fontSize: "14px", lineHeight: 1.4 }}>{title}</strong>
            {description && (
              <p style={{ margin: "6px 0 16px", color: "#6d7870", fontSize: "12px", lineHeight: 1.55 }}>
                {description}
              </p>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                onClick={() => finish(false)}
                style={{
                  border: "1px solid #dfe5dd",
                  borderRadius: "7px",
                  background: "#fff",
                  color: "#536158",
                  padding: "8px 12px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => finish(true)}
                style={{
                  border: "0",
                  borderRadius: "7px",
                  background: destructive ? "#a74c45" : "#32735f",
                  color: "#fff",
                  padding: "8px 12px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        );
      },
      { duration: 0, dismissible: false, position: "top-center" },
    );
  });
}
