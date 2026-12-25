import React from "react";
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import {
  getEventContent,
  getObservationResult,
} from "../logic/eventContentHelpers";
import {
  getEventGroupSummaryParts,
  getSingleToolEvent,
  translateEventGroupSummaryPart,
} from "../logic/eventGroupSummary";
import { buildActionById } from "../logic/eventThoughtHelpers";
import type { ActionEvent, OpenHandsEvent } from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isAgentErrorEvent,
  isObservationEvent,
  isUserRejectObservation,
} from "../types/typeGuards";
import { DisclosureCaret } from "./CollapsibleThinking";
import {
  formatEventTimestamp,
  SuccessIndicator,
} from "./GenericEventMessage";
import { IsInEventGroupContext } from "./IsInEventGroupContext";
import { PathInteractiveContext, resolveToolBody } from "./ToolVisualizers";

export interface EventGroupProps {
  /** The events represented by this group. Used to compute the summary. */
  events: OpenHandsEvent[];
  hasReasoning?: boolean;
  /**
   * Full event history. Used to resolve the action behind each observation so
   * the summary counts it as the right kind of step. Falls back to `events`
   * when omitted.
   */
  allEvents?: OpenHandsEvent[];
  /** Reuse the message list's history index across every visible group. */
  actionById?: ReadonlyMap<string, ActionEvent>;
  /**
   * `true` while this group is the last item of the chat and the agent is
   * running. The header then shows live status instead of the summary.
   */
  isLive?: boolean;
  /**
   * Open state kept by the message list, so the group stays open when it
   * remounts. Falls back to local state when omitted.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The fully-rendered event messages to show when the group is expanded. */
  children: React.ReactNode;
}

/**
 * Collapsible container that wraps a run of consecutive agent action/observation
 * events into a single summary card.
 */
export function EventGroup({
  events,
  hasReasoning = false,
  allEvents,
  actionById,
  isLive = false,
  open,
  onOpenChange,
  children,
}: EventGroupProps) {
  const { t, lang, isEn } = useI18n();
  const [localExpanded, setLocalExpanded] = React.useState(false);
  const expanded = open ?? localExpanded;
  const toggleExpanded = () =>
    onOpenChange ? onOpenChange(!expanded) : setLocalExpanded(!expanded);
  const contentId = React.useId();
  const buttonId = `${contentId}-toggle`;
  const lookupSource = allEvents ?? events;
  const resolvedActions = React.useMemo(
    () => actionById ?? buildActionById(lookupSource),
    [actionById, lookupSource],
  );

  if (events.length === 0 && !hasReasoning) {
    return null;
  }

  const summarySeparator = isEn ? ", " : "、";
  let summary: React.ReactNode = getEventGroupSummaryParts(
    events,
    lookupSource,
    resolvedActions,
  )
    .map((part) => translateEventGroupSummaryPart(part, lang))
    .join(summarySeparator);

  summary ||= t("思考过程", "Thinking");

  const singleTool = getSingleToolEvent(events);
  if (singleTool) {
    const actionId =
      isObservationEvent(singleTool) || isUserRejectObservation(singleTool)
        ? singleTool.action_id
        : undefined;
    const action = actionId ? resolvedActions.get(actionId) : undefined;
    summary = (
      <PathInteractiveContext.Provider value={false}>
        {
          getEventContent(singleTool, action, {
            lang,
            resolveBody: (ev, act) => resolveToolBody(ev, lang, act),
          }).title
        }
      </PathInteractiveContext.Provider>
    );
  }

  if (isLive) {
    const erroredToolCallIds = new Set(
      lookupSource.filter(isAgentErrorEvent).map((e) => e.tool_call_id),
    );
    const running = events.find(
      (event) =>
        (isActionEvent(event) && !erroredToolCallIds.has(event.tool_call_id)) ||
        (isACPToolCallEvent(event) &&
          (event.status === "pending" || event.status === "in_progress")),
    );
    summary = running ? (
      <PathInteractiveContext.Provider value={false}>
        {
          getEventContent(running, undefined, {
            lang,
            resolveBody: (ev, act) => resolveToolBody(ev, lang, act),
          }).title
        }
      </PathInteractiveContext.Provider>
    ) : (
      t("思考中…", "Thinking")
    );
  }

  const timestampLabel = formatEventTimestamp(singleTool?.timestamp, lang);
  const singleResult =
    singleTool && isObservationEvent(singleTool)
      ? getObservationResult(singleTool)
      : undefined;
  const busy = isLive;

  return (
    <div
      className="mt-2 w-full py-1 text-sm [&+article]:mt-2"
      data-testid="event-group"
    >
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {busy ? summary : null}
      </span>

      <button
        id={buttonId}
        type="button"
        onClick={toggleExpanded}
        aria-controls={contentId}
        aria-expanded={expanded}
        aria-label={
          expanded
            ? t("收起操作组", "Collapse step group")
            : t("展开操作组", "Expand step group")
        }
        title={timestampLabel ?? undefined}
        data-testid="event-group-toggle"
        className="flex max-w-full cursor-pointer items-center gap-2 text-left text-muted transition-colors hover:text-foreground"
      >
        <span className="truncate">{summary}</span>
        <DisclosureCaret open={expanded} />
        {singleResult === "timeout" && (
          <SuccessIndicator status={singleResult} />
        )}
        {singleTool && isUserRejectObservation(singleTool) && (
          <span
            data-testid="rejected-indicator"
            className="shrink-0 text-danger"
          >
            {t("已拒绝", "Rejected")}
          </span>
        )}
        {busy && (
          <LoaderCircle
            data-testid="spinner-icon"
            className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-muted motion-reduce:animate-none"
          />
        )}
      </button>

      {expanded && (
        <div
          id={contentId}
          role="region"
          aria-labelledby={buttonId}
          className="mt-1.5 flex flex-col divide-y divide-border-subtle/50 rounded-lg border border-border-subtle/50 [&>*]:px-3"
          data-testid="event-group-content"
        >
          <IsInEventGroupContext.Provider value={true}>
            {children}
          </IsInEventGroupContext.Provider>
        </div>
      )}
    </div>
  );
}
