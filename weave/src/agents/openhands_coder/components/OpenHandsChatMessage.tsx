import React from "react";
import { Check, ChevronUp, Copy, LoaderCircle, Paperclip, Square, X } from "lucide-react";
import { MemberAvatar } from "../../../components/ui/MemberAvatar";
import { copyToClipboard } from "../../../services/externalLauncher";
import { useI18n } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import type { MemberAttribution } from "../adapters/messageToOpenHandsEvents";
import {
  messageExpansionKey,
  usePersistentExpansion,
} from "../stores/useExpansionStore";
import type { SourceType } from "../types/ohEvents";
import { cn } from "../utils/cn";
import { type AttachmentPayload, formatFileSize } from "../utils/fileValidation";
import {
  UserMessageBody,
  USER_MESSAGE_LINE_HEIGHT_PX,
} from "./UserMessageBody";

export type ChatMessagePendingStatus = "sending" | "error";

export interface ChatMessageAction {
  icon: React.ReactNode;
  onClick: () => void;
  tooltip?: string;
}

export type ChatMessageAttribution = MemberAttribution & {
  timestamp?: string;
};

export interface OpenHandsChatMessageProps {
  type: SourceType;
  message: string;
  actions?: ChatMessageAction[];
  isFromPlanningAgent?: boolean;
  pendingStatus?: ChatMessagePendingStatus;
  pendingLabel?: string;
  showPendingStatus?: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
  onStop?: () => void;
  timestamp?: string;
  isStreaming?: boolean;
  /** Optional persistent expansion key (falls back to eventId or local state). */
  expansionKey?: string;
  eventId?: string;
  /** Multi-member attribution (R4) & persisted attachments. */
  attribution?: ChatMessageAttribution;
  attachments?: AttachmentPayload[];
  imageUrls?: string[];
}

function formatMessageTime(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    return trimmed;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return trimmed;
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ImageLightboxModal({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const { t } = useI18n();

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);

  return (
    <div
      data-testid="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("图片大图预览", "Full size image preview")}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-xs"
    >
      <div
        className="relative max-h-[90vh] max-w-[90vw]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="image-lightbox-close"
          aria-label={t("关闭预览", "Close preview")}
          onClick={onClose}
          className="absolute -right-3 -top-3 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
        >
          <X className="h-4 w-4" />
        </button>
        <img
          src={src}
          alt={alt}
          className="max-h-[85vh] max-w-[85vw] rounded-xl object-contain shadow-lg"
        />
      </div>
    </div>
  );
}

export function OpenHandsChatMessage({
  type,
  message,
  children,
  actions,
  isFromPlanningAgent = false,
  pendingStatus,
  pendingLabel,
  showPendingStatus = true,
  onRetry,
  onDismiss,
  onStop,
  timestamp,
  expansionKey,
  eventId,
  attribution,
  attachments: attachmentsProp,
  imageUrls: imageUrlsProp,
}: React.PropsWithChildren<OpenHandsChatMessageProps>) {
  const { t } = useI18n();
  const [isHovering, setIsHovering] = React.useState(false);
  const [isCopy, setIsCopy] = React.useState(false);
  const [lightboxSrc, setLightboxSrc] = React.useState<{
    src: string;
    alt: string;
  } | null>(null);

  const resolvedExpansionKey =
    expansionKey ??
    (eventId ? messageExpansionKey(eventId, "truncation") : undefined);
  const [isExpanded, , setExpanded, clearExpanded] = usePersistentExpansion(
    resolvedExpansionKey,
    false,
  );
  const [isTruncatable, setIsTruncatable] = React.useState(false);
  const [isSingleLinePendingMessage, setIsSingleLinePendingMessage] =
    React.useState(true);
  const pendingMessageContentRef = React.useRef<HTMLDivElement>(null);

  const previousMessageRef = React.useRef(message);
  React.useEffect(() => {
    if (previousMessageRef.current === message) return;
    previousMessageRef.current = message;
    clearExpanded();
  }, [message, clearExpanded]);

  const handleCopyToClipboard = async () => {
    if (await copyToClipboard(message)) {
      setIsCopy(true);
    }
  };

  React.useEffect(() => {
    if (!isCopy) return undefined;
    const timeout = window.setTimeout(() => {
      setIsCopy(false);
    }, 2000);
    return () => window.clearTimeout(timeout);
  }, [isCopy]);

  const isPendingUserMessage =
    type === "user" &&
    (pendingStatus === "error" || pendingStatus === "sending");
  const canStopPendingMessage = pendingStatus === "sending" && onStop != null;
  const showStopButton = canStopPendingMessage && isHovering;
  const useTruncatedUserBody = type === "user";
  const isCollapsed = useTruncatedUserBody && isTruncatable && !isExpanded;

  React.useLayoutEffect(() => {
    if (!canStopPendingMessage) return undefined;
    const content = pendingMessageContentRef.current;
    if (!content) return undefined;

    const measure = () => {
      const lineHeight = Number.parseFloat(
        getComputedStyle(content).lineHeight,
      );
      const linePx =
        Number.isFinite(lineHeight) && lineHeight > 0
          ? lineHeight
          : USER_MESSAGE_LINE_HEIGHT_PX;
      setIsSingleLinePendingMessage(content.scrollHeight <= linePx + 1);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [message, canStopPendingMessage]);

  // Combine persisted attachments and message image URLs without duplicates
  const resolvedAttachments = attachmentsProp ?? attribution?.attachments ?? [];
  const galleryImages = React.useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ src: string; alt: string }> = [];

    for (const att of resolvedAttachments) {
      if (att.isImage && !att.uploadAsFile && att.dataUrl && !seen.has(att.dataUrl)) {
        seen.add(att.dataUrl);
        items.push({ src: att.dataUrl, alt: att.name });
      }
    }
    for (const url of imageUrlsProp ?? []) {
      if (url && !seen.has(url)) {
        seen.add(url);
        items.push({ src: url, alt: t("附带图片", "Attached image") });
      }
    }
    return items;
  }, [resolvedAttachments, imageUrlsProp, t]);

  const fileChips = React.useMemo(
    () =>
      resolvedAttachments.filter(
        (att) => !att.isImage || att.uploadAsFile || !att.dataUrl,
      ),
    [resolvedAttachments],
  );

  const hasAttachments = galleryImages.length > 0 || fileChips.length > 0;
  const hasBubbleChildren =
    React.Children.count(children) > 0 || hasAttachments;

  const effectiveTimestamp = attribution?.timestamp ?? timestamp;
  const formattedTime = formatMessageTime(effectiveTimestamp);
  const senderMember = attribution?.senderMember;
  const senderName = attribution?.senderName || senderMember?.name || "";
  const showUserAttributionHeader =
    type === "user" && Boolean(senderMember || senderName || formattedTime);

  const messageContent = useTruncatedUserBody ? (
    <div ref={pendingMessageContentRef} className="min-w-0">
      <UserMessageBody
        message={message}
        isHovering={isHovering}
        isExpanded={isExpanded}
        onTruncatableChange={setIsTruncatable}
      />
    </div>
  ) : (
    <div
      ref={pendingMessageContentRef}
      className="min-w-0 text-sm leading-6 whitespace-normal break-words"
    >
      <MarkdownRenderer allowHtml>{message}</MarkdownRenderer>
    </div>
  );

  const messageBubble = (
    <article
      data-testid={`${type}-message`}
      data-pending-status={pendingStatus}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      className={cn(
        "rounded-2xl relative w-fit max-w-full flex flex-col",
        hasBubbleChildren && "gap-2",
        type === "user" &&
          "max-w-[85%] bg-[#F4F4F2] dark:bg-[#2d333b] border border-[#E8E8E5] dark:border-[#373e47] self-end px-4 py-2.5",
        type === "agent" && "w-full max-w-full bg-transparent",
        isFromPlanningAgent &&
          type === "agent" &&
          "border border-[#597ff4] bg-[#F4F4F2] dark:bg-[#2d333b] p-4 rounded-xl",
        pendingStatus === "error" && "border-[#B42318]/40 dark:border-[#e5534b]/40",
      )}
    >
      <div
        className={cn(
          "absolute -top-2.5 -right-1 z-10 items-center gap-1",
          !isHovering && !isCopy
            ? "hidden"
            : pendingStatus === "sending"
              ? "hidden"
              : "flex",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        {actions?.map((action, index) => (
          <button
            key={index}
            type="button"
            onClick={action.onClick}
            title={action.tooltip}
            aria-label={action.tooltip || `Action ${index + 1}`}
            className="w-6 h-6 rounded-full border border-[#E2E2DF] dark:border-[#444c56] bg-white dark:bg-[#2d333b] flex items-center justify-center text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5] shadow-xs cursor-pointer"
          >
            {action.icon}
          </button>
        ))}

        <button
          type="button"
          onClick={handleCopyToClipboard}
          disabled={isCopy}
          title={isCopy ? t("已复制", "Copied") : t("复制消息", "Copy message")}
          aria-label={
            isCopy ? t("已复制", "Copied") : t("复制消息", "Copy message")
          }
          data-testid="copy-to-clipboard-button"
          className="w-6 h-6 rounded-full border border-[#E2E2DF] dark:border-[#444c56] bg-white dark:bg-[#2d333b] flex items-center justify-center text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5] shadow-xs cursor-pointer"
        >
          {isCopy ? (
            <Check className="w-3 h-3 text-[#15803D] dark:text-[#8ddb8c]" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>

      {messageContent}

      {galleryImages.length > 0 && (
        <div
          data-testid="image-carousel"
          className="flex items-center gap-2 overflow-x-auto pt-1"
        >
          {galleryImages.map((img, idx) => (
            <button
              key={`${img.alt}-${idx}`}
              type="button"
              data-testid="expand-image-button"
              aria-label={t("查看大图", "View full size image")}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxSrc(img);
              }}
              className="relative shrink-0 rounded-lg border border-[#E2E2DF] dark:border-[#444c56] overflow-hidden cursor-zoom-in hover:opacity-90 transition-opacity"
            >
              <img
                src={img.src}
                alt={img.alt}
                className="h-16 w-16 object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {fileChips.length > 0 && (
        <div
          data-testid="message-attachment-chips"
          className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-[#E8E8E5] dark:border-[#373e47]"
        >
          {fileChips.map((att, idx) => (
            <span
              key={`${att.name}-${idx}`}
              title={`${att.name} (${formatFileSize(att.size)})`}
              className="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#22272e] border border-[#E5E5E1] dark:border-[#444c56] text-[#686864] dark:text-[#909dab]"
            >
              <Paperclip className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[160px] text-[#141413] dark:text-[#cdd9e5]">
                {att.name}
              </span>
              {att.size > 0 && (
                <span className="font-mono-code text-[10px] text-[#989892] dark:text-[#768390]">
                  {formatFileSize(att.size)}
                </span>
              )}
            </span>
          ))}
        </div>
      )}

      {useTruncatedUserBody && isTruncatable && isExpanded && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(false);
          }}
          className="self-start inline-flex items-center gap-1 text-[11px] font-medium text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5]"
        >
          <ChevronUp className="w-3 h-3" />
          <span>{t("收起", "Show less")}</span>
        </button>
      )}

      {canStopPendingMessage ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onStop?.();
          }}
          data-testid="chat-message-stop"
          aria-label={t("停止", "Stop")}
          aria-hidden={!showStopButton}
          tabIndex={showStopButton ? 0 : -1}
          className={cn(
            "group absolute z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#ECECE9] dark:bg-[#444c56] text-[#141413] dark:text-[#cdd9e5] transition-opacity duration-150",
            isSingleLinePendingMessage
              ? "right-3 top-1/2 -translate-y-1/2"
              : "right-3 bottom-2.5",
            showStopButton ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <Square className="h-3 w-3 fill-current" />
        </button>
      ) : null}

      {isCollapsed ? (
        <button
          type="button"
          data-testid="chat-message-expand"
          aria-expanded={false}
          aria-label={t("展开更多", "View more")}
          className="absolute inset-0 z-1 cursor-pointer rounded-2xl border-0 bg-transparent p-0"
          onClick={() => setExpanded(true)}
        />
      ) : null}

      {children}

      {type !== "user" && formattedTime && !isPendingUserMessage && (
        <div
          data-testid="message-timestamp"
          title={effectiveTimestamp}
          className={cn(
            "absolute top-full left-0 z-10 pt-0.5 text-[11px] leading-4 text-[#989892] dark:text-[#768390] font-mono-code transition-opacity",
            isHovering ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <time dateTime={effectiveTimestamp}>{formattedTime}</time>
        </div>
      )}

      {lightboxSrc && (
        <ImageLightboxModal
          src={lightboxSrc.src}
          alt={lightboxSrc.alt}
          onClose={() => setLightboxSrc(null)}
        />
      )}
    </article>
  );

  const wrappedBubble = showUserAttributionHeader ? (
    <div className="flex w-full flex-col items-end gap-1 mt-4">
      <div
        data-testid="user-message-attribution"
        className="flex items-center gap-1.5 px-1 text-[11px] text-[#989892] dark:text-[#768390]"
      >
        {senderMember ? (
          <MemberAvatar member={senderMember} size="xs" />
        ) : senderName ? (
          <span className="w-[18px] h-[18px] rounded-full bg-[#ECECE9] dark:bg-[#444c56] text-[#3F3F3C] dark:text-[#adbac7] text-[10px] font-medium inline-flex items-center justify-center shrink-0 select-none">
            {senderName.trim().slice(0, 1).toUpperCase() || "M"}
          </span>
        ) : null}
        {senderName && (
          <span className="font-medium text-[#686864] dark:text-[#909dab]">
            {senderName}
          </span>
        )}
        {formattedTime && (
          <time
            dateTime={effectiveTimestamp}
            title={effectiveTimestamp}
            className="font-mono-code"
          >
            {formattedTime}
          </time>
        )}
      </div>
      {messageBubble}
    </div>
  ) : (
    <div className={cn("w-full flex flex-col", type === "user" ? "items-end mt-4" : "mt-4")}>
      {messageBubble}
    </div>
  );

  if (type === "user" && pendingStatus === "error") {
    return (
      <div className="flex w-full flex-col items-end gap-1.5">
        {wrappedBubble}
        <div
          role="alert"
          data-testid="chat-message-error"
          className="flex items-center gap-2 text-xs text-[#B42318] dark:text-[#f47067]"
        >
          <span>{t("消息发送失败", "Failed to send message")}</span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="cursor-pointer rounded-md border border-[#E8E8E5] dark:border-[#373e47] px-2 py-1 text-xs font-normal text-[#141413] dark:text-[#cdd9e5] hover:bg-[#EFEFED] dark:hover:bg-[#373e47]"
              data-testid="chat-message-retry"
            >
              {t("重试", "Retry")}
            </button>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              className="cursor-pointer rounded-md border border-[#E8E8E5] dark:border-[#373e47] px-2 py-1 text-xs font-normal text-[#141413] dark:text-[#cdd9e5] hover:bg-[#EFEFED] dark:hover:bg-[#373e47]"
              data-testid="chat-message-dismiss"
            >
              {t("忽略", "Dismiss")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (type === "user" && pendingStatus === "sending" && showPendingStatus) {
    return (
      <div className="flex w-full max-w-full flex-col">
        {wrappedBubble}
        <div className="mt-3 w-full py-1 text-sm">
          <div
            role="status"
            aria-live="polite"
            data-testid="chat-message-sending"
            className="flex items-center gap-2 text-[#686864] dark:text-[#909dab]"
          >
            <span>{pendingLabel || t("正在发送…", "Sending...")}</span>
            <LoaderCircle
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
            />
          </div>
        </div>
      </div>
    );
  }

  return wrappedBubble;
}

export const ChatMessage = OpenHandsChatMessage;
