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
      className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white border border-[#E5E5E1] rounded-2xl ${maxWidthClass} w-full p-5 shadow-lg`}
      >
        {children}
      </div>
    </div>
  );
}
