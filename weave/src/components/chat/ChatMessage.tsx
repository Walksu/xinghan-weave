import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, Bot, Check, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { copyToClipboard } from "../../services/externalLauncher";
import { useI18n } from "../../services/i18n";
import type { Member, WeaveMessage } from "../../types/weave";
import { MemberAvatar } from "../ui/MemberAvatar";
import { MarkdownRenderer } from "./MarkdownRenderer";

/**
 * Ported & adapted from OpenHands-main:
 * - src/components/features/chat/chat-message.tsx
 * - src/components/features/chat/user-message-body.tsx
 */
const USER_MESSAGE_MAX_LINES = 5;
const USER_MESSAGE_LENGTH_THRESHOLD = 360;
const USER_MESSAGE_LINE_HEIGHT_PX = 24;

interface ChatMessageProps {
  message: WeaveMessage;
  senderMember?: Member;
  isCurrentUser?: boolean;
}

export function ChatMessage({
  message,
  senderMember,
  isCurrentUser = false,
}: ChatMessageProps) {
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
    const isError = message.metadata?.level === "error";
    return (
      <div
        data-testid="system-message"
        className={`rounded-xl border px-3.5 py-2.5 text-[12.5px] flex items-start gap-2.5 ${
          isError
            ? "bg-[#FEF2F2] border-[#FECACA] text-[#B42318]"
            : "bg-[#FAFAF9] border-[#E8E8E5] text-[#686864]"
        }`}
      >
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-[11px] opacity-80 mb-0.5">
            <span className="font-medium">{message.senderName || "WEAVE System"}</span>
            <span className="font-mono-code">{message.time}</span>
          </div>
          <div className="whitespace-pre-wrap break-words leading-relaxed">
            {message.content}
          </div>
        </div>
      </div>
    );
  }

  if (message.role === "user") {
    const isCollapsed = isTruncatable && !isExpanded;
    return (
      <article
        data-testid="user-message"
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        className={`flex flex-col gap-1 ${isCurrentUser ? "items-end" : "items-start"}`}
      >
        <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#989892]">
          {senderMember && <MemberAvatar member={senderMember} size="xs" />}
          <span className="font-medium text-[#686864]">
            {message.senderName || senderMember?.name || t("成员", "Member")}
          </span>
          <span className="font-mono-code">{message.time}</span>
        </div>

        <div className="relative max-w-[85%] rounded-2xl bg-[#F4F4F2] border border-[#E8E8E5] px-4 py-2.5">
          <button
            type="button"
            onClick={handleCopy}
            title={t("复制消息", "Copy message")}
            className={`absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full border border-[#E2E2DF] bg-white flex items-center justify-center text-[#686864] hover:text-[#141413] shadow-sm transition-opacity ${
              isHovering || copied ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            {copied ? (
              <Check className="w-3 h-3 text-[#15803D]" />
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

          {isTruncatable && (
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#686864] hover:text-[#141413]"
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

  // Assistant / Agent message
  return (
    <article
      data-testid="agent-message"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      className="relative flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 text-[11.5px]">
          <span className="w-5 h-5 rounded-md bg-[#141413] text-white flex items-center justify-center shrink-0">
            <Bot className="w-3 h-3" />
          </span>
          <span className="font-semibold text-[#141413]">
            {message.senderName || "OpenHands Agent"}
          </span>
          <span className="font-mono-code text-[11px] text-[#989892]">
            {message.time}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          title={t("复制回复", "Copy reply")}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-[#686864] hover:text-[#141413] hover:bg-[#F4F4F2] transition ${
            isHovering || copied ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#15803D]" />
              <span className="text-[#15803D]">{t("已复制", "Copied")}</span>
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
