import React from "react";
import { ChevronDown, ChevronRight, ChevronUp, Lightbulb } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import { getEventContent, parseMessageFromEvent } from "../logic/eventContentHelpers";
import {
  getActionThoughtText,
  getReasoningContent,
  splitInlineThink,
} from "../logic/eventThoughtHelpers";
import {
  messageExpansionKey,
  usePersistentExpansion,
} from "../stores/useExpansionStore";
import type {
  ActionEvent,
  AgentErrorEvent,
  FinishAction,
  MessageEvent,
} from "../types/ohEvents";
import { isAgentErrorEvent } from "../types/typeGuards";
import {
  type ChatMessageAction,
  type ChatMessageAttribution,
  OpenHandsChatMessage,
} from "./OpenHandsChatMessage";

// =============================================================================
// ThoughtEventMessage
// =============================================================================

export interface ThoughtEventMessageProps {
  event: ActionEvent;
  actions?: ChatMessageAction[];
  isFromPlanningAgent?: boolean;
  attribution?: ChatMessageAttribution;
}

export function ThoughtEventMessage({
  event,
  actions,
  isFromPlanningAgent = false,
  attribution,
}: ThoughtEventMessageProps) {
  const thoughtContent = getActionThoughtText(event);

  if (!thoughtContent.trim()) {
    return null;
  }

  return (
    <OpenHandsChatMessage
      type="agent"
      message={thoughtContent}
      actions={actions}
      isFromPlanningAgent={isFromPlanningAgent}
      timestamp={event.timestamp}
      eventId={event.id}
      expansionKey={messageExpansionKey(event.id, "thought-truncation")}
      attribution={attribution}
    />
  );
}

// =============================================================================
// FinishEventMessage
// =============================================================================

export interface FinishEventMessageProps {
  event: ActionEvent<FinishAction>;
  isFromPlanningAgent?: boolean;
  attribution?: ChatMessageAttribution;
}

export function FinishEventMessage({
  event,
  isFromPlanningAgent = false,
  attribution,
}: FinishEventMessageProps) {
  const { lang, t } = useI18n();
  const eventContent = getEventContent(event, undefined, lang);
  const message =
    typeof eventContent.details === "string"
      ? eventContent.details
      : String(eventContent.details ?? "");

  return (
    <>
      <OpenHandsChatMessage
        type="agent"
        message={message}
        isFromPlanningAgent={isFromPlanningAgent}
        timestamp={event.timestamp}
        eventId={event.id}
        expansionKey={messageExpansionKey(event.id, "finish-truncation")}
        attribution={attribution}
      />
      {event.critic_result != null && (
        <div
          data-testid="critic-result-badge"
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8E5] dark:border-[#2E2E2A] bg-[#FAFAF9] dark:bg-[#20201E] px-2.5 py-1 text-[11px] text-[#686864] dark:text-[#A4A49D]"
        >
          <span className="font-medium text-[#141413] dark:text-[#F1F1EE]">
            {t("质量评估", "Critic Score")}:
          </span>
          <span className="font-mono-code">
            {Number(event.critic_result.score).toFixed(2)}
          </span>
          {event.critic_result.message && (
            <span className="truncate max-w-[320px]">
              · {event.critic_result.message}
            </span>
          )}
        </div>
      )}
    </>
  );
}

// =============================================================================
// ErrorEventMessage
// =============================================================================

export interface ErrorEventMessageProps {
  event: AgentErrorEvent;
  expansionKey?: string;
}

export function ErrorEventMessage({
  event,
  expansionKey,
}: ErrorEventMessageProps) {
  const { t } = useI18n();
  const resolvedKey =
    expansionKey ?? messageExpansionKey(event.id, "error-details");
  const [showDetails, toggleDetails] = usePersistentExpansion(
    resolvedKey,
    false,
  );

  if (!isAgentErrorEvent(event)) {
    return null;
  }

  return (
    <div
      data-testid="agent-error-event"
      className="my-2 flex w-full flex-col gap-2 rounded-xl border border-[#FECACA] dark:border-[rgba(248,113,113,0.28)] bg-[#FEF2F2] dark:bg-[rgba(239,68,68,0.14)] px-3.5 py-2.5 text-sm text-[#B42318] dark:text-[#FCA5A5]"
    >
      <div className="flex items-center justify-between gap-2 font-medium">
        <span>
          {t("Agent 执行出现错误", "Agent encountered an error")}
          {event.tool_name ? ` (${event.tool_name})` : ""}
        </span>
        <button
          type="button"
          onClick={toggleDetails}
          aria-expanded={showDetails}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs font-normal hover:bg-black/5 dark:hover:bg-white/10"
        >
          <span>
            {showDetails ? t("收起详情", "Hide details") : t("查看详情", "Details")}
          </span>
          {showDetails ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {showDetails && (
        <div className="text-[12.5px] text-[#991B1B] dark:text-[#FECACA]">
          <MarkdownRenderer allowHtml={false}>{event.error}</MarkdownRenderer>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// Inline Collapsible Thinking (self-contained fallback for reasoning blocks)
// =============================================================================

function InlineCollapsibleThinking({
  content,
  expansionId,
}: {
  content: string;
  expansionId: string;
}) {
  const { t } = useI18n();
  const [expanded, toggleExpanded] = usePersistentExpansion(
    expansionId,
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
          expanded
            ? t("收起思考过程", "Collapse thinking")
            : t("展开思考过程", "Expand thinking")
        }
        data-testid="collapsible-thinking-toggle"
        className="flex w-full cursor-pointer items-center gap-1.5 text-left text-[12.5px] text-[#686864] dark:text-[#A4A49D] hover:text-[#141413] dark:hover:text-[#F1F1EE]"
      >
        <Lightbulb className="h-3.5 w-3.5 shrink-0" />
        <span className="font-normal">{t("思考过程", "Thinking")}</span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        )}
      </button>

      {expanded && (
        <div
          className="mt-1.5 border-l-2 border-[#E8E8E5] dark:border-[#2E2E2A] pl-3.5 text-[12.5px] text-[#686864] dark:text-[#A4A49D]"
          data-testid="collapsible-thinking-content"
        >
          <MarkdownRenderer allowHtml={false}>{content}</MarkdownRenderer>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// UserAssistantEventMessage
// =============================================================================

export interface UserAssistantEventMessageProps {
  event: MessageEvent;
  suppressReasoning?: boolean;
  isLastMessage?: boolean;
  isFromPlanningAgent?: boolean;
  attribution?: ChatMessageAttribution;
  actions?: ChatMessageAction[];
  /** Optional custom thinking renderer (e.g. M5a's CollapsibleThinking). */
  renderThinking?: (reasoning: string, expansionId: string) => React.ReactNode;
}

function UserAssistantEventMessageComponent({
  event,
  suppressReasoning = false,
  isFromPlanningAgent = false,
  attribution,
  actions,
  renderThinking,
}: UserAssistantEventMessageProps) {
  const { t } = useI18n();
  const parsed = parseMessageFromEvent(event);

  const { reasoning: inlineThink, message } =
    event.source === "agent"
      ? splitInlineThink(parsed)
      : { reasoning: "", message: parsed };

  const reasoning = [
    event.source === "agent" ? getReasoningContent(event.llm_message) : "",
    inlineThink,
  ]
    .filter(Boolean)
    .join("\n\n");

  const imageUrls: string[] = [];
  if (Array.isArray(event.llm_message.content)) {
    event.llm_message.content.forEach((content) => {
      if (content.type === "image") {
        imageUrls.push(...content.image_urls);
      }
    });
  }

  const hasAttachments = (attribution?.attachments?.length ?? 0) > 0;
  const hasVisibleBubble =
    event.source === "user" ||
    message.trim().length > 0 ||
    imageUrls.length > 0 ||
    hasAttachments;

  const reasoningExpansionId = messageExpansionKey(event.id, "reasoning");

  return (
    <>
      {!suppressReasoning && reasoning && (
        renderThinking ? (
          renderThinking(reasoning, reasoningExpansionId)
        ) : (
          <InlineCollapsibleThinking
            content={reasoning}
            expansionId={reasoningExpansionId}
          />
        )
      )}

      {hasVisibleBubble && (
        <OpenHandsChatMessage
          type={event.source}
          message={message}
          isFromPlanningAgent={isFromPlanningAgent}
          actions={actions}
          timestamp={event.timestamp}
          eventId={event.id}
          attribution={attribution}
          imageUrls={imageUrls}
        />
      )}

      {event.source === "agent" && event.critic_result != null && (
        <div
          data-testid="critic-result-badge"
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8E5] dark:border-[#2E2E2A] bg-[#FAFAF9] dark:bg-[#20201E] px-2.5 py-1 text-[11px] text-[#686864] dark:text-[#A4A49D]"
        >
          <span className="font-medium text-[#141413] dark:text-[#F1F1EE]">
            {t("质量评估", "Critic Score")}:
          </span>
          <span className="font-mono-code">
            {Number(event.critic_result.score).toFixed(2)}
          </span>
          {event.critic_result.message && (
            <span className="truncate max-w-[320px]">
              · {event.critic_result.message}
            </span>
          )}
        </div>
      )}
    </>
  );
}

export const UserAssistantEventMessage = React.memo(
  UserAssistantEventMessageComponent,
);
