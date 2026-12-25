import { Check } from "lucide-react";

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-[#141413] text-white text-[12px] font-medium px-3.5 py-2 rounded-full shadow-overlay flex items-center gap-2">
      <Check className="w-3.5 h-3.5 text-[#4ADE80] dark:text-[#15803D]" />
      <span>{message}</span>
    </div>
  );
}
