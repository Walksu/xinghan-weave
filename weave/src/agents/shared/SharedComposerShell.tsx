import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { ArrowUp } from "lucide-react";
import { useI18n } from "../../services/i18n";

export interface SharedComposerShellProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  disabled?: boolean;
  submitDisabled?: boolean;
  submitTitle?: string;
  rows?: number;
  topSlot?: ReactNode;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function SharedComposerShell({
  value,
  onChange,
  onSubmit,
  placeholder,
  disabled = false,
  submitDisabled,
  submitTitle,
  rows = 2,
  topSlot,
  leftSlot,
  rightSlot,
  ariaLabel,
  className = "",
}: SharedComposerShellProps) {
  const { t } = useI18n();
  const isSubmitDisabled = disabled || (submitDisabled ?? !value.trim());

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitDisabled) return;
    onSubmit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isSubmitDisabled) {
        onSubmit();
      }
    }
  };

  return (
    <div
      data-testid="shared-composer-shell"
      className={`shrink-0 border-t border-[#E8E8E5] dark:border-[#373e47] bg-white dark:bg-[#22272e] px-[clamp(16px,4vw,48px)] py-3 ${className}`.trim()}
    >
      <form
        onSubmit={handleFormSubmit}
        className="w-full max-w-[920px] mx-auto"
      >
        <div className="rounded-xl border border-[#DFDFDB] dark:border-[#444c56] bg-white dark:bg-[#2d333b] focus-within:border-[#141413] dark:focus-within:border-[#9A9A92] transition-colors p-2.5">
          {topSlot}
          <textarea
            rows={rows}
            value={value}
            disabled={disabled}
            aria-label={ariaLabel || placeholder || t("输入消息", "Message")}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-[#141413] dark:text-[#cdd9e5] placeholder-[#989892] dark:placeholder-[#768390] focus:outline-none px-1 border-0"
          />
          <div className="mt-2 pt-2 border-t border-[#F0F0ED] dark:border-[#373e47] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              {leftSlot}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {rightSlot}
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className="codex-btn-primary w-7 h-7 rounded-full flex items-center justify-center shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                title={submitTitle || t("发送", "Send")}
                aria-label={submitTitle || t("发送", "Send")}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
