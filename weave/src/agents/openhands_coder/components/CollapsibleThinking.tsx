import { Lightbulb } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import { usePersistentExpansion } from "../stores/useExpansionStore";
import { cn } from "../utils/cn";
import { useRowExpansionKey } from "./RowExpansionContext";

export interface CollapsibleThinkingProps {
  /** The thinking / reasoning content to display when expanded. */
  content: string;
  expansionId?: string;
}

/** Small solid triangle: points right when closed, down when open. */
export function DisclosureCaret({
  open,
  className,
}: {
  open: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 10 10"
      aria-hidden
      className={cn(
        "h-2.5 w-2.5 flex-shrink-0 fill-muted transition-transform duration-150",
        open && "rotate-90",
        className,
      )}
    >
      <path d="M3.5 1.5 L8 5 L3.5 8.5 Z" />
    </svg>
  );
}

/**
 * Renders agent thinking or extended reasoning content inside a collapsible
 * section. Collapsed by default so the chat stays compact — especially useful
 * when the thinking language differs from the conversation language.
 */
export function CollapsibleThinking({
  content,
  expansionId = "reasoning",
}: CollapsibleThinkingProps) {
  const { t } = useI18n();
  const expansionKey = useRowExpansionKey(expansionId);
  const [expanded, toggleExpanded] = usePersistentExpansion(
    expansionKey,
    false,
  );

  if (!content.trim()) {
    return null;
  }

  return (
    <div
      className="my-1 w-full py-1 text-sm"
      data-testid="collapsible-thinking"
    >
      <button
        type="button"
        onClick={toggleExpanded}
        aria-expanded={expanded}
        aria-label={
          expanded ? t("收起思考过程", "Collapse thinking") : t("展开思考过程", "Expand thinking")
        }
        data-testid="collapsible-thinking-toggle"
        className="flex w-full cursor-pointer items-center gap-2 text-left text-muted transition-colors hover:text-foreground"
      >
        <span className="font-normal text-muted">
          {t("思考过程", "Thinking")}
        </span>
        <DisclosureCaret open={expanded} />
      </button>

      {expanded && (
        <div
          className="mt-1.5 border-l border-border-subtle pl-4 text-muted"
          data-testid="collapsible-thinking-content"
        >
          <MarkdownRenderer compact>{content}</MarkdownRenderer>
        </div>
      )}
    </div>
  );
}

/**
 * Reasoning text without a disclosure of its own, for a group whose header is
 * already the "Thinking" disclosure.
 */
export function ThinkingContent({ content }: CollapsibleThinkingProps) {
  if (!content.trim()) {
    return null;
  }

  return (
    <div
      className="py-2 text-sm text-muted"
      data-testid="thinking-content"
    >
      <MarkdownRenderer compact>{content}</MarkdownRenderer>
    </div>
  );
}

/**
 * Reasoning shown at the top of a tool step's own details, so it is one click
 * away on the step instead of a separate dropdown above it.
 */
export function StepThinking({ content }: CollapsibleThinkingProps) {
  const { t } = useI18n();

  if (!content.trim()) {
    return null;
  }

  return (
    <div className="flex flex-col gap-0.5 text-xs" data-testid="step-thinking">
      <span className="flex items-center gap-2 font-normal text-muted">
        <Lightbulb className="h-3.5 w-3.5 flex-shrink-0 text-muted" />
        {t("思考过程", "Thinking")}
      </span>
      <div className="pl-5 text-muted">
        <MarkdownRenderer compact>{content}</MarkdownRenderer>
      </div>
    </div>
  );
}
