import type { ReactNode } from "react";

interface ModalProps {
  open: boolean;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({
  open,
  maxWidthClass = "max-w-lg",
  onClose,
  children,
}: ModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/25 dark:bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white dark:bg-[var(--bg-elevated)] border border-[#E5E5E1] dark:border-[#444c56] rounded-2xl ${maxWidthClass} w-full max-h-[calc(100vh-2rem)] overflow-y-auto p-5 shadow-modal`}
      >
        {children}
      </div>
    </div>
  );
}
