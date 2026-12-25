import React from "react";
import { Check, CircleAlert, CircleX, Copy, RotateCcw, X } from "lucide-react";
import { copyToClipboard } from "../../../services/externalLauncher";
import { useI18n } from "../../../services/i18n";
import { cn } from "../utils/cn";

export interface ErrorMessageBannerProps {
  message: string;
  /** Structured error code (e.g. "ACPAuthRequired", "KERNEL_OFFLINE"). */
  code?: string | null;
  title?: string | null;
  timestamp?: string | null;
  onDismiss?: () => void;
  onRetry?: () => void;
  retryLabel?: string;
  variant?: "error" | "warning";
  className?: string;
}

const DEFAULT_MAX_COLLAPSED_CHARS = 220;

function getErrorCodeHeader(
  code: string | null | undefined,
  t: (zh: string, en: string) => string,
): string | null {
  if (!code) return null;
  const normalized = code.trim();
  switch (normalized) {
    case "ACPAuthRequired":
    case "AUTH_REQUIRED":
      return t("凭据认证失效，请重新认证", "Authentication required");
    case "LLM_NOT_CONFIGURED":
      return t("模型尚未配置", "LLM is not configured");
    case "KERNEL_OFFLINE":
      return t("本地执行内核离线", "Local execution kernel offline");
    case "RATE_LIMIT":
      return t("模型请求频率受限", "Rate limit exceeded");
    default:
      return normalized;
  }
}

export function ErrorMessageBanner({
  message,
  code,
  title,
  timestamp,
  onDismiss,
  onRetry,
  retryLabel,
  variant = "error",
  className,
}: ErrorMessageBannerProps) {
  const { t } = useI18n();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [isMultiLine, setIsMultiLine] = React.useState(false);
  const [isCopied, setIsCopied] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const headerText = title || getErrorCodeHeader(code, t);
  const shouldShowToggle = message.length > DEFAULT_MAX_COLLAPSED_CHARS;
  const isCollapsed = shouldShowToggle && !isExpanded;

  const handleCopy = async () => {
    const payload = headerText ? `${headerText}: ${message}` : message;
    const success = await copyToClipboard(payload);
    if (success) {
      setIsCopied(true);
    }
  };

  React.useEffect(() => {
    if (!isCopied) return undefined;
    const timeout = window.setTimeout(() => {
      setIsCopied(false);
    }, 2000);
    return () => window.clearTimeout(timeout);
  }, [isCopied]);

  React.useEffect(() => {
    setIsCopied(false);
  }, [message]);

  React.useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return undefined;

    const updateIsMultiLine = () => {
      const lineHeight = Number.parseFloat(
        getComputedStyle(content).lineHeight,
      );
      if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
        setIsMultiLine(false);
        return;
      }
      setIsMultiLine(content.getBoundingClientRect().height > lineHeight * 1.5);
    };

    updateIsMultiLine();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(updateIsMultiLine);
    observer.observe(content);
    return () => observer.disconnect();
  }, [message, isCollapsed, isExpanded]);

  const isWarning = variant === "warning";

  return (
    <div
      role="alert"
      data-testid="error-message-banner"
      className={cn(
        "flex w-full gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm",
        isWarning
          ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] dark:border-[rgba(251,191,36,0.28)] dark:bg-[rgba(217,119,6,0.14)] dark:text-[#e3b341]"
          : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] dark:border-[rgba(248,113,113,0.28)] dark:bg-[rgba(239,68,68,0.14)] dark:text-[#f47067]",
        isMultiLine || headerText ? "items-start" : "items-center",
        className,
      )}
    >
      {isWarning ? (
        <CircleAlert
          aria-hidden
          className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#e3b341]"
          strokeWidth={2}
          data-testid="warning-message-banner-icon"
        />
      ) : (
        <CircleX
          aria-hidden
          className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318] dark:text-[#e5534b]"
          strokeWidth={2}
          data-testid="error-message-banner-icon"
        />
      )}

      <div className="min-w-0 flex-1">
        {(headerText || timestamp) && (
          <div
            className="mb-0.5 flex items-center justify-between gap-2 text-xs font-semibold"
            data-testid="error-message-banner-header"
          >
            <span className="truncate">{headerText}</span>
            {timestamp && (
              <span className="font-mono-code text-[11px] font-normal opacity-80 shrink-0">
                {timestamp}
              </span>
            )}
          </div>
        )}

        <div
          ref={contentRef}
          className={cn(
            "whitespace-pre-wrap break-words text-[12.5px] leading-5 opacity-95",
            isCollapsed && "line-clamp-3",
          )}
          data-testid="error-message-banner-content"
        >
          {message}
        </div>

        {shouldShowToggle && (
          <button
            type="button"
            className="mt-1 cursor-pointer text-xs font-medium underline underline-offset-2 opacity-90 hover:opacity-100"
            onClick={() => setIsExpanded((prev) => !prev)}
            data-testid="error-message-banner-toggle"
          >
            {isExpanded
              ? t("收起", "View less")
              : t("展开全部", "View more")}
          </button>
        )}
      </div>

      <div
        className={cn(
          "flex shrink-0 gap-1",
          isMultiLine || headerText ? "self-start" : "items-center",
        )}
      >
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-current/25 bg-white/70 dark:bg-black/20 px-2 py-1 text-xs font-medium hover:bg-white dark:hover:bg-black/35"
            data-testid="error-message-banner-retry"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            <span>{retryLabel || t("重试", "Retry")}</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleCopy}
          className="shrink-0 cursor-pointer rounded-md p-1 opacity-75 hover:bg-black/5 dark:hover:bg-white/10 hover:opacity-100"
          title={isCopied ? t("已复制", "Copied") : t("复制错误信息", "Copy error")}
          aria-label={isCopied ? t("已复制", "Copied") : t("复制", "Copy")}
          data-testid="error-message-banner-copy"
        >
          {isCopied ? (
            <Check className="h-4 w-4 text-[#15803D] dark:text-[#8ddb8c]" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}
        </button>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="shrink-0 cursor-pointer rounded-md p-1 opacity-75 hover:bg-black/5 dark:hover:bg-white/10 hover:opacity-100"
            title={t("关闭", "Close")}
            aria-label={t("关闭", "Close")}
            data-testid="error-message-banner-dismiss"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
