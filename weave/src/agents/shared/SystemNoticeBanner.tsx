import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Info,
  RotateCcw,
  X,
} from "lucide-react";
import { useI18n } from "../../services/i18n";

export type SystemNoticeVariant = "info" | "warning" | "error";

export interface SystemNoticeBannerProps {
  variant?: SystemNoticeVariant;
  title?: string;
  message: string;
  timestamp?: string;
  details?: string;
  onRetry?: () => void;
  retryLabel?: string;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_STYLES: Record<
  SystemNoticeVariant,
  { container: string; icon: typeof Info }
> = {
  error: {
    container:
      "bg-[#FEF2F2] border-[#FECACA] text-[#B42318] dark:bg-[rgba(239,68,68,0.14)] dark:border-[rgba(248,113,113,0.28)] dark:text-[#FCA5A5]",
    icon: AlertCircle,
  },
  warning: {
    container:
      "bg-[#FFFBEB] border-[#FDE68A] text-[#B45309] dark:bg-[rgba(217,119,6,0.14)] dark:border-[rgba(251,191,36,0.28)] dark:text-[#FCD34D]",
    icon: AlertTriangle,
  },
  info: {
    container:
      "bg-[#FAFAF9] border-[#E8E8E5] text-[#686864] dark:bg-[#20201E] dark:border-[#2E2E2A] dark:text-[#A4A49D]",
    icon: Info,
  },
};

export function SystemNoticeBanner({
  variant = "info",
  title,
  message,
  timestamp,
  details,
  onRetry,
  retryLabel,
  onDismiss,
  className = "",
}: SystemNoticeBannerProps) {
  const { t } = useI18n();
  const [showDetails, setShowDetails] = useState(false);
  const style = VARIANT_STYLES[variant];
  const Icon = style.icon;

  return (
    <div
      data-testid="system-notice-banner"
      role={variant === "error" ? "alert" : "status"}
      className={`rounded-xl border px-3.5 py-2.5 text-[12.5px] flex items-start gap-2.5 ${style.container} ${className}`.trim()}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        {(title || timestamp) && (
          <div className="flex items-center justify-between gap-2 text-[11px] opacity-85 mb-0.5">
            <span className="font-medium truncate">
              {title || "WEAVE System"}
            </span>
            {timestamp && (
              <span className="font-mono-code shrink-0">{timestamp}</span>
            )}
          </div>
        )}
        <div className="whitespace-pre-wrap break-words leading-relaxed">
          {message}
        </div>
        {(details || onRetry) && (
          <div className="mt-1.5 flex items-center gap-3 flex-wrap">
            {details && (
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium opacity-85 hover:opacity-100"
              >
                {showDetails ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <span>
                  {showDetails
                    ? t("隐藏详情", "Hide details")
                    : t("查看详情", "Show details")}
                </span>
              </button>
            )}
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 text-[11px] font-medium underline underline-offset-2 opacity-90 hover:opacity-100"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{retryLabel || t("重试", "Retry")}</span>
              </button>
            )}
          </div>
        )}
        {details && showDetails && (
          <pre className="mt-2 p-2.5 rounded-lg bg-white/70 dark:bg-black/25 border border-current/15 text-[11px] font-mono-code overflow-x-auto whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
            {details}
          </pre>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("关闭提示", "Dismiss")}
          className="p-0.5 rounded opacity-70 hover:opacity-100 shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
