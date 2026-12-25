import React from "react";
import { useI18n } from "../../../services/i18n";
import type { ApprovalItem } from "../../../types/weave";
import {
  InlineApprovalCard,
  InlineDiffCard,
  SystemNoticeBanner,
} from "../../shared";
import type { AgentWorkspaceSharedComponents } from "../../types";
import type { MemberAttribution } from "../adapters/messageToOpenHandsEvents";
import {
  createSkillReadyEvent,
  isCorrectiveNudge,
  parseMessageFromEvent,
  shouldShowSkillReadyEvent,
} from "../logic/eventContentHelpers";
import { getReasoningContent, splitInlineThink } from "../logic/eventThoughtHelpers";
import type {
  ActionEvent,
  FinishAction,
  HookExecutionEvent,
  MessageEvent,
  ThinkAction,
  UIEvent,
} from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isAgentErrorEvent,
  isHookExecutionEvent,
  isMessageEvent,
  isObservationEvent,
  isPlanningFileEditorObservationEvent,
  isStreamingDeltaEvent,
  isUserMessageEvent,
  isUserRejectObservation,
  isWeaveApprovalEvent,
  isWeaveDiffEvent,
  isWeaveSystemEvent,
} from "../types/typeGuards";
import { cn } from "../utils/cn";
import { CollapsibleThinking } from "./CollapsibleThinking";
import {
  ErrorEventMessage,
  FinishEventMessage,
  ThoughtEventMessage,
  UserAssistantEventMessage,
} from "./EventMessageParts";
import {
  GenericEventMessage,
  GenericEventMessageWrapper,
} from "./GenericEventMessage";
import { useStandaloneEventRowClass } from "./IsInEventGroupContext";
import { OpenHandsChatMessage } from "./OpenHandsChatMessage";

export interface EventMessageProps {
  event: UIEvent;
  correspondingAction?: ActionEvent | null;
  isLastMessage: boolean;
  isInLast10Actions: boolean;
  suppressThought?: boolean;
  suppressReasoning?: boolean;
  attribution?: MemberAttribution;
  approvalById?: ReadonlyMap<string, ApprovalItem>;
  currentUserId?: string;
  onApproveApproval?: (approvalId: string) => void;
  onRejectApproval?: (approvalId: string, note: string) => void;
  sharedComponents?: AgentWorkspaceSharedComponents;
}

function HookExecutionRow({ event }: { event: HookExecutionEvent }) {
  const { t } = useI18n();
  const standaloneRowClass = useStandaloneEventRowClass();

  const statusText = event.blocked
    ? t("已拦截", "blocked")
    : event.success
      ? null
      : t("失败", "failed");

  const statusClassName = event.blocked
    ? "bg-warning-soft text-warning-soft-foreground"
    : "bg-danger-soft text-danger-soft-foreground";

  const successStatus: "success" | "error" | undefined = event.blocked
    ? undefined
    : event.success
      ? "success"
      : "error";

  const cmdPreview =
    event.hook_command.length > 80
      ? `${event.hook_command.slice(0, 77)}...`
      : event.hook_command;

  const title = (
    <span>
      {t("钩子", "Hook")}: {event.hook_event_type}
      {event.tool_name && (
        <span className="ml-2 text-muted">({event.tool_name})</span>
      )}
      {statusText && (
        <span className={cn("ml-2 rounded px-1.5 py-0.5 text-xs", statusClassName)}>
          {statusText}
        </span>
      )}
    </span>
  );

  const details = (
    <div className="flex flex-col gap-2 text-xs text-muted">
      <div>
        <span>{t("命令", "Command")}:</span>{" "}
        <code className="rounded bg-surface-deep px-1.5 py-0.5 font-mono-code text-foreground">
          {cmdPreview}
        </code>
      </div>
      {event.exit_code !== null && (
        <div>
          <span>{t("退出码", "Exit code")}:</span> {event.exit_code}
        </div>
      )}
      {event.blocked && event.reason && (
        <div className="text-warning-soft-foreground">
          <span>{t("拦截原因", "Blocked reason")}:</span> {event.reason}
        </div>
      )}
      {event.additional_context && (
        <div>
          <span>{t("附加上下文", "Context")}:</span> {event.additional_context}
        </div>
      )}
      {event.error && (
        <div className="text-danger-soft-foreground">
          <span>{t("错误", "Error")}:</span> {event.error}
        </div>
      )}
      {event.stdout && (
        <div>
          <span>{t("标准输出", "Output")}:</span>
          <pre className="mt-1 max-h-40 overflow-auto rounded bg-surface-deep p-2 font-mono-code text-xs text-foreground">
            {event.stdout}
          </pre>
        </div>
      )}
      {event.stderr && (
        <div>
          <span>{t("标准错误", "Stderr")}:</span>
          <pre className="mt-1 max-h-40 overflow-auto rounded bg-surface-deep p-2 font-mono-code text-xs text-warning-soft-foreground">
            {event.stderr}
          </pre>
        </div>
      )}
    </div>
  );

  return (
    <GenericEventMessage
      title={title}
      details={details}
      success={successStatus}
      timestamp={event.timestamp}
      className={standaloneRowClass}
    />
  );
}

const NOOP = () => {};

function EventMessageComponent({
  event,
  correspondingAction: suppliedCorrespondingAction,
  isLastMessage,
  suppressThought = false,
  suppressReasoning = false,
  attribution,
  approvalById,
  currentUserId = "",
  onApproveApproval = NOOP,
  onRejectApproval = NOOP,
  sharedComponents,
}: EventMessageProps) {
  const { t } = useI18n();
  const isFromPlanningAgent = Boolean(event.isFromPlanningAgent);

  const renderThinking = React.useCallback(
    (reasoning: string, expansionId: string) => (
      <CollapsibleThinking content={reasoning} expansionId={expansionId} />
    ),
    [],
  );

  // 1. WEAVE interleaved approval gate card
  if (isWeaveApprovalEvent(event)) {
    const ApprovalCardComp =
      sharedComponents?.InlineApprovalCard ?? InlineApprovalCard;
    const rawApprovalId = event.message.metadata?.approvalId;
    const approvalId =
      typeof rawApprovalId === "string" ? rawApprovalId : undefined;
    const approval = approvalId ? approvalById?.get(approvalId) : undefined;
    return (
      <ApprovalCardComp
        message={event.message}
        approval={approval}
        currentUserId={currentUserId}
        onApprove={onApproveApproval}
        onReject={onRejectApproval}
      />
    );
  }

  // 2. WEAVE interleaved CodePatch diff card
  if (isWeaveDiffEvent(event)) {
    const DiffCardComp = sharedComponents?.InlineDiffCard ?? InlineDiffCard;
    return <DiffCardComp message={event.message} />;
  }

  // 3. WEAVE system notices & errors
  if (isWeaveSystemEvent(event)) {
    return (
      <SystemNoticeBanner
        variant={event.level}
        title={event.senderName}
        message={event.content}
        timestamp={event.timestamp}
        details={event.detail}
      />
    );
  }

  // 4. Agent error events
  if (isAgentErrorEvent(event)) {
    return <ErrorEventMessage event={event} />;
  }

  // 5. Hook execution events
  if (isHookExecutionEvent(event)) {
    return <HookExecutionRow event={event} />;
  }

  // 6. ACP sub-agent tool call events
  if (isACPToolCallEvent(event)) {
    return (
      <GenericEventMessageWrapper event={event} isLastMessage={isLastMessage} />
    );
  }

  // 7. Streaming delta events
  if (isStreamingDeltaEvent(event)) {
    const { reasoning: inlineThink, message } = splitInlineThink(
      event.content ?? "",
      { streaming: true },
    );
    const reasoningContent = [event.reasoning_content ?? "", inlineThink]
      .filter(Boolean)
      .join("\n\n");

    return (
      <>
        {!suppressReasoning && reasoningContent && (
          <CollapsibleThinking
            content={reasoningContent}
            expansionId={`reasoning-${event.id}`}
          />
        )}
        {message && (
          <OpenHandsChatMessage
            type="agent"
            message={message}
            isFromPlanningAgent={isFromPlanningAgent}
            timestamp={event.timestamp}
            isStreaming
          />
        )}
      </>
    );
  }

  // 8. Finish actions
  if (isActionEvent(event) && event.action.kind === "FinishAction") {
    return (
      <FinishEventMessage
        event={event as ActionEvent<FinishAction>}
        isFromPlanningAgent={isFromPlanningAgent}
        attribution={attribution}
      />
    );
  }

  // 9. ThinkAction -> CollapsibleThinking
  if (isActionEvent(event) && event.action.kind === "ThinkAction") {
    const thinkAction = event as ActionEvent<ThinkAction>;
    return (
      <CollapsibleThinking
        content={thinkAction.action.thought}
        expansionId={`reasoning-${thinkAction.id}`}
      />
    );
  }

  // 10. Action events
  if (isActionEvent(event)) {
    const reasoningContent = getReasoningContent(event);
    return (
      <>
        {!suppressThought && (
          <ThoughtEventMessage
            event={event}
            isFromPlanningAgent={isFromPlanningAgent}
            attribution={attribution}
          />
        )}
        <GenericEventMessageWrapper
          event={event}
          isLastMessage={isLastMessage}
          reasoning={suppressReasoning ? "" : reasoningContent}
        />
      </>
    );
  }

  // 11. Observation events
  if (isObservationEvent(event)) {
    if (isPlanningFileEditorObservationEvent(event)) {
      return null;
    }

    const correspondingAction = suppliedCorrespondingAction ?? undefined;
    const shouldShowThought =
      !suppressThought &&
      correspondingAction &&
      isActionEvent(correspondingAction) &&
      correspondingAction.action.kind !== "ThinkAction";

    const reasoningContent =
      correspondingAction && isActionEvent(correspondingAction)
        ? getReasoningContent(correspondingAction)
        : "";

    return (
      <>
        {shouldShowThought && (
          <ThoughtEventMessage
            event={correspondingAction}
            isFromPlanningAgent={isFromPlanningAgent}
            attribution={attribution}
          />
        )}
        <GenericEventMessageWrapper
          event={event}
          isLastMessage={isLastMessage}
          reasoning={suppressReasoning ? "" : reasoningContent}
          correspondingAction={
            correspondingAction && isActionEvent(correspondingAction)
              ? correspondingAction
              : undefined
          }
        />
      </>
    );
  }

  // 12. User reject observations
  if (isUserRejectObservation(event)) {
    const correspondingAction = suppliedCorrespondingAction ?? undefined;
    const reasoningContent = correspondingAction
      ? getReasoningContent(correspondingAction)
      : "";

    return (
      <>
        {!suppressThought && correspondingAction && (
          <ThoughtEventMessage
            event={correspondingAction}
            isFromPlanningAgent={isFromPlanningAgent}
            attribution={attribution}
          />
        )}
        <GenericEventMessageWrapper
          event={event}
          isLastMessage={isLastMessage}
          reasoning={suppressReasoning ? "" : reasoningContent}
          correspondingAction={correspondingAction}
        />
      </>
    );
  }

  // 13. User & Assistant MessageEvents
  if (isMessageEvent(event)) {
    const messageEvent = event as MessageEvent;

    if (isCorrectiveNudge(messageEvent)) {
      const nudgeText = parseMessageFromEvent(messageEvent);
      return (
        <div
          data-testid="corrective-nudge-message"
          className="my-1 rounded-lg border border-border-subtle bg-surface-raised px-3 py-2 text-xs text-muted"
        >
          {nudgeText ||
            t(
              "系统已提醒 Agent 继续执行工具调用或输出回复。",
              "System nudged the agent to continue with a tool call or message.",
            )}
        </div>
      );
    }

    if (isUserMessageEvent(event) && shouldShowSkillReadyEvent(messageEvent)) {
      try {
        const skillReadyEvent = createSkillReadyEvent(messageEvent);
        return (
          <>
            <UserAssistantEventMessage
              event={messageEvent}
              suppressReasoning={suppressReasoning}
              isLastMessage={false}
              isFromPlanningAgent={isFromPlanningAgent}
              attribution={attribution}
              renderThinking={renderThinking}
            />
            <GenericEventMessageWrapper
              event={skillReadyEvent}
              isLastMessage={isLastMessage}
            />
          </>
        );
      } catch {
        // Fall through to normal message rendering if skill ready creation fails
      }
    }

    return (
      <UserAssistantEventMessage
        event={messageEvent}
        suppressReasoning={suppressReasoning}
        isLastMessage={isLastMessage}
        isFromPlanningAgent={isFromPlanningAgent}
        attribution={attribution}
        renderThinking={renderThinking}
      />
    );
  }

  // 14. Generic fallback
  return (
    <GenericEventMessageWrapper event={event} isLastMessage={isLastMessage} />
  );
}

export const EventMessage = React.memo(EventMessageComponent);
EventMessage.displayName = "EventMessage";
