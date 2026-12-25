import React from "react";
import { useI18n } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import { cn } from "../utils/cn";

export const USER_MESSAGE_MAX_LINES = 5;
export const USER_MESSAGE_LENGTH_THRESHOLD = 360;
export const USER_MESSAGE_LINE_HEIGHT_PX = 24;

export interface UserMessageBodyProps {
  message: string;
  isHovering: boolean;
  isExpanded: boolean;
  onTruncatableChange: (truncatable: boolean) => void;
}

export function UserMessageBody({
  message,
  isHovering,
  isExpanded,
  onTruncatableChange,
}: UserMessageBodyProps) {
  const { t } = useI18n();
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [isTruncatable, setIsTruncatable] = React.useState(false);

  React.useEffect(() => {
    onTruncatableChange(isTruncatable);
  }, [isTruncatable, onTruncatableChange]);

  React.useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || isExpanded) {
      setIsTruncatable(false);
      return undefined;
    }

    const measure = () => {
      const lineHeight = Number.parseFloat(
        getComputedStyle(content).lineHeight,
      );
      const linePx =
        Number.isFinite(lineHeight) && lineHeight > 0
          ? lineHeight
          : USER_MESSAGE_LINE_HEIGHT_PX;
      const maxHeight = USER_MESSAGE_MAX_LINES * linePx;
      const newlineCount = (message.match(/\n/g) ?? []).length;

      const truncatable =
        content.scrollHeight > maxHeight + 1 ||
        newlineCount >= USER_MESSAGE_MAX_LINES ||
        message.trim().length > USER_MESSAGE_LENGTH_THRESHOLD;

      setIsTruncatable(truncatable);
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(content);

    return () => observer.disconnect();
  }, [message, isExpanded]);

  const isCollapsed = isTruncatable && !isExpanded;

  return (
    <div className="relative min-w-0">
      <div
        ref={contentRef}
        className={cn(
          "text-sm leading-6 whitespace-normal break-words",
          isCollapsed && "line-clamp-5 overflow-hidden",
        )}
      >
        <MarkdownRenderer allowHtml={false} compact>
          {message}
        </MarkdownRenderer>
      </div>

      {isCollapsed ? (
        <>
          <div
            aria-hidden
            data-testid="chat-message-truncation-gradient"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#F4F4F2] dark:from-[#262624] to-transparent"
          />
          <span
            data-testid="chat-message-view-more"
            className={cn(
              "pointer-events-none absolute bottom-1 left-1/2 z-10 inline-flex -translate-x-1/2 items-center rounded-full border border-[#E2E2DF] dark:border-[#3F3F3A] bg-white dark:bg-[#222220] px-2.5 py-0.5 text-xs font-normal text-[#141413] dark:text-[#F1F1EE] shadow-xs transition-opacity duration-150",
              isHovering ? "opacity-100" : "opacity-0",
            )}
          >
            {t("展开更多", "View more")}
          </span>
        </>
      ) : null}
    </div>
  );
}
