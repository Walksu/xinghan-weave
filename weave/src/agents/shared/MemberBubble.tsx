import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bot, Check, ChevronDown, ChevronUp, Copy, Paperclip } from "lucide-react";
import { MemberAvatar } from "../../components/ui/MemberAvatar";
import { copyToClipboard } from "../../services/externalLauncher";
import { useI18n } from "../../services/i18n";
import type { AgentAttachmentInput, Member, WeaveMessage } from "../../types/weave";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { SystemNoticeBanner } from "./SystemNoticeBanner";

/**
 * Shared multi-member attribution message bubble.
 * Ported & generalized from ChatMessage.tsx + OpenHands-main user-message-body.tsx.
 */
const USER_MESSAGE_MAX_LINES = 5;
const USER_MESSAGE_LENGTH_THRESHOLD = 360;
const USER_MESSAGE_LINE_HEIGHT_PX = 24;

export interface MemberBubbleProps {
  message: WeaveMessage;
  senderMember?: Member;
  isCurrentUser?: boolean;
}

function getAttachmentList(metadata: Record<string, unknown>): AgentAttachmentInput[] {
  if (!Array.isArray(metadata?.attachments)) return [];
  return metadata.attachments.filter(
    (item): item is AgentAttachmentInput =>
      Boolean(item) && typeof item === "object" && typeof (item as AgentAttachmentInput).name === "string",
  );
}

export function MemberBubble({
  message,
  senderMember,
  isCurrentUser = false,
}: MemberBubbleProps) {
  const { t } = useI18n();
  const [isHovering, setIsHovering] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncatable, setIsTruncatable] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsExpanded(false);
  }, [message.content]);

  useLayoutEffect(() => {
    if (message.role !== "user" || isExpanded) {
      setIsTruncatable(false);
      return;
    }
    const el = bodyRef.current;
    if (!el) return;

    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
      const linePx =
        Number.isFinite(lineHeight) && lineHeight > 0
          ? lineHeight
          : USER_MESSAGE_LINE_HEIGHT_PX;
      const maxHeight = USER_MESSAGE_MAX_LINES * linePx;
      const newlineCount = (message.content.match(/\n/g) ?? []).length;
      const truncatable =
        el.scrollHeight > maxHeight + 1 ||
        newlineCount >= USER_MESSAGE_MAX_LINES ||
        message.content.trim().length > USER_MESSAGE_LENGTH_THRESHOLD;
      setIsTruncatable(truncatable);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [message.role, message.content, isExpanded]);

  const handleCopy = async () => {
    await copyToClipboard(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (message.role === "system") {
    const level = message.metadata?.level;
    const variant =
      level === "error" ? "error" : level === "warning" ? "warning" : "info";
    const details =
      typeof message.metadata?.details === "string"
        ? message.metadata.details
        : undefined;
    return (
      <div data-testid="system-message">
        <SystemNoticeBanner
          variant={variant}
          title={message.senderName || "WEAVE System"}
          message={message.content}
          timestamp={message.time}
          details={details}
        />
      </div>
    );
  }

  const displayName =
    message.senderName ||
    senderMember?.name ||
    (message.role === "user" ? t("成员", "Member") : "Assistant");

  if (message.role === "user") {
    const isCollapsed = isTruncatable && !isExpanded;
    const attachments = getAttachmentList(message.metadata ?? {});
    const fallbackShort = displayName.trim().slice(0, 1).toUpperCase() || "M";

    return (
      <article
        data-testid="user-message"
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        className={`flex flex-col gap-1 ${isCurrentUser ? "items-end" : "items-start"}`}
      >
        <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#989892] dark:text-[#768390]">
          {senderMember ? (
            <MemberAvatar member={senderMember} size="xs" />
          ) : (
            <span className="w-[18px] h-[18px] rounded-full bg-[#ECECE9] dark:bg-[#444c56] text-[#3F3F3C] dark:text-[#adbac7] text-[10px] font-medium inline-flex items-center justify-center shrink-0 select-none">
              {fallbackShort}
            </span>
          )}
          <span className="font-medium text-[#686864] dark:text-[#909dab]">
            {displayName}
          </span>
          <span className="font-mono-code">{message.time}</span>
        </div>

        <div className="relative max-w-[85%] rounded-2xl bg-[#F4F4F2] dark:bg-[#2d333b] border border-[#E8E8E5] dark:border-[#373e47] px-4 py-2.5">
          <button
            type="button"
            onClick={handleCopy}
            title={t("复制消息", "Copy message")}
            aria-label={t("复制消息", "Copy message")}
            className={`absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full border border-[#E2E2DF] dark:border-[#444c56] bg-white dark:bg-[#2d333b] flex items-center justify-center text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5] shadow-xs transition-opacity ${
              isHovering || copied ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            {copied ? (
              <Check className="w-3 h-3 text-[#15803D] dark:text-[#8ddb8c]" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>

          <div
            ref={bodyRef}
            className={`min-w-0 ${isCollapsed ? "line-clamp-5 overflow-hidden" : ""}`}
          >
            <MarkdownRenderer allowHtml={false} compact>
              {message.content}
            </MarkdownRenderer>
          </div>

          {attachments.length > 0 && (
            <div className="mt-2 pt-2 border-t border-[#E8E8E5] dark:border-[#373e47] flex items-center gap-1.5 flex-wrap">
              {attachments.map((att, idx) =>
                att.isImage && att.dataUrl ? (
                  <img
                    key={`${att.name}-${idx}`}
                    src={att.dataUrl}
                    alt={att.name}
                    className="h-14 w-14 object-cover rounded-lg border border-[#E2E2DF] dark:border-[#444c56]"
                  />
                ) : (
                  <span
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#22272e] border border-[#E5E5E1] dark:border-[#444c56] text-[#686864] dark:text-[#909dab]"
                  >
                    <Paperclip className="w-3 h-3 shrink-0" />
                    <span className="truncate max-w-[160px]">{att.name}</span>
                  </span>
                ),
              )}
            </div>
          )}

          {isTruncatable && (
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5]"
            >
              {isExpanded ? (
                <>
                  <ChevronUp className="w-3 h-3" />
                  <span>{t("收起", "Show less")}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" />
                  <span>{t("展开全部", "View more")}</span>
                </>
              )}
            </button>
          )}
        </div>
      </article>
    );
  }

  // Assistant / Agent / Collaborator response message
  return (
    <article
      data-testid="agent-message"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      className="relative flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 text-[11.5px]">
          {senderMember ? (
            <MemberAvatar member={senderMember} size="sm" />
          ) : (
            <span className="w-5 h-5 rounded-md bg-[#141413] dark:bg-[#316dca] text-white dark:text-[#ffffff] flex items-center justify-center shrink-0">
              <Bot className="w-3 h-3" />
            </span>
          )}
          <span className="font-semibold text-[#141413] dark:text-[#cdd9e5]">
            {displayName}
          </span>
          <span className="font-mono-code text-[11px] text-[#989892] dark:text-[#768390]">
            {message.time}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          title={t("复制回复", "Copy reply")}
          aria-label={t("复制回复", "Copy reply")}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5] hover:bg-[#F4F4F2] dark:hover:bg-[#373e47] transition ${
            isHovering || copied ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#15803D] dark:text-[#8ddb8c]" />
              <span className="text-[#15803D] dark:text-[#8ddb8c]">
                {t("已复制", "Copied")}
              </span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>{t("复制", "Copy")}</span>
            </>
          )}
        </button>
      </div>

      <div className="pl-7 min-w-0">
        <MarkdownRenderer allowHtml>{message.content}</MarkdownRenderer>
      </div>
    </article>
  );
}
