import React from "react";
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import type { ApprovalItem } from "../../../types/weave";
import type { AgentWorkspaceSharedComponents } from "../../types";
import type { MemberAttribution } from "../adapters/messageToOpenHandsEvents";
import { getSingleToolEvent } from "../logic/eventGroupSummary";
import { buildActionById } from "../logic/eventThoughtHelpers";
import {
  getGroupKey,
  groupEvents,
  isToolRowItem,
  renderedItemKey,
  type RenderedItem,
} from "../logic/groupEvents";
import { useExpansionStore } from "../stores/useExpansionStore";
import type { OpenHandsEvent } from "../types/ohEvents";
import {
  isObservationEvent,
  isPlanningFileEditorObservationEvent,
  isStreamingDeltaEvent,
  isUserRejectObservation,
} from "../types/typeGuards";
import { cn } from "../utils/cn";
import { CollapsibleThinking, ThinkingContent } from "./CollapsibleThinking";
import { EventGroup } from "./EventGroup";
import { EventMessage } from "./EventMessage";
import { ThoughtEventMessage } from "./EventMessageParts";
import {
  EventExpansionContext,
  RowExpansionContext,
} from "./RowExpansionContext";
import { getStepKey, StepDisclosureContext } from "./StepDisclosureContext";

export interface MessagesProps {
  taskId?: string;
  messages: OpenHandsEvent[];
  allEvents: OpenHandsEvent[];
  isAgentRunning?: boolean;
  attributionByEventId?: ReadonlyMap<string, MemberAttribution>;
  approvalById?: ReadonlyMap<string, ApprovalItem>;
  currentUserId?: string;
  onApproveApproval?: (approvalId: string) => void;
  onRejectApproval?: (approvalId: string, note: string) => void;
  sharedComponents?: AgentWorkspaceSharedComponents;
}

function StepDisclosureProvider({
  stepKey,
  open,
  detailsOnly,
  setRowOpen,
  children,
}: {
  stepKey: string;
  open: boolean | undefined;
  detailsOnly: boolean;
  setRowOpen: (key: string, open: boolean) => void;
  children: React.ReactNode;
}) {
  const value = React.useMemo(
    () => ({
      open,
      detailsOnly,
      setOpen: (next: boolean) => setRowOpen(stepKey, next),
    }),
    [open, detailsOnly, setRowOpen, stepKey],
  );
  return (
    <StepDisclosureContext.Provider value={value}>
      {children}
    </StepDisclosureContext.Provider>
  );
}

const getLastEventId = (events: OpenHandsEvent[]) =>
  events.length > 0 ? events[events.length - 1]?.id : undefined;
const getLastEvent = (events: OpenHandsEvent[]) =>
  events.length > 0 ? events[events.length - 1] : undefined;

export const Messages: React.FC<MessagesProps> = React.memo(
  ({
    taskId,
    messages,
    allEvents,
    isAgentRunning = false,
    attributionByEventId,
    approvalById,
    currentUserId,
    onApproveApproval,
    onRejectApproval,
    sharedComponents,
  }) => {
    const { t } = useI18n();

    const [openRows, setOpenRows] = React.useState<
      ReadonlyMap<string, boolean>
    >(() => new Map());
    React.useEffect(() => setOpenRows(new Map()), [taskId]);

    const setRowOpen = React.useCallback((key: string, open: boolean) => {
      setOpenRows((prev) => new Map(prev).set(key, open));
    }, []);

    const actionById = React.useMemo(
      () => buildActionById(allEvents),
      [allEvents],
    );

    const renderedItems = React.useMemo(
      () => groupEvents(messages, 1, allEvents, 1, actionById),
      [messages, allEvents, actionById],
    );

    const trimsAfterToolRow = React.useMemo(() => {
      const flags: boolean[] = [];
      let previousVisible: RenderedItem | undefined;
      for (const item of renderedItems) {
        flags.push(
          previousVisible !== undefined && isToolRowItem(previousVisible),
        );
        const isHiddenPlanning =
          item.kind === "single" &&
          isPlanningFileEditorObservationEvent(item.event);
        if (!isHiddenPlanning) {
          previousVisible = item;
        }
      }
      return flags;
    }, [renderedItems]);

    const eventIndexes = React.useMemo(
      () => new Map(messages.map((event, index) => [event, index])),
      [messages],
    );

    const groupedReasoningIds = React.useMemo(
      () =>
        new Set(
          renderedItems.flatMap((item) =>
            item.kind === "group"
              ? (item.reasoning ?? []).map((reasoning) => reasoning.id)
              : [],
          ),
        ),
      [renderedItems],
    );

    const visibleTailItem = React.useMemo(() => {
      for (let index = renderedItems.length - 1; index >= 0; index -= 1) {
        const candidate = renderedItems[index];
        if (
          !(
            candidate.kind === "single" &&
            isPlanningFileEditorObservationEvent(candidate.event)
          )
        ) {
          return candidate;
        }
      }
      return undefined;
    }, [renderedItems]);

    const tailItemKey = visibleTailItem
      ? renderedItemKey(visibleTailItem)
      : undefined;

    const showThinkingLine =
      isAgentRunning &&
      visibleTailItem?.kind !== "group" &&
      !(
        messages.length && isStreamingDeltaEvent(messages[messages.length - 1])
      );

    const rowKeys = React.useMemo(
      () => renderedItems.map(renderedItemKey),
      [renderedItems],
    );
    const pruneExpansion = useExpansionStore((s) => s.prune);
    React.useEffect(() => {
      pruneExpansion(new Set(rowKeys));
    }, [rowKeys, pruneExpansion]);

    const renderEventMessage = (
      event: OpenHandsEvent,
      index: number,
      suppressThought: boolean,
      detailsOnly = false,
    ) => {
      const stepKey = getStepKey(event);
      const correspondingAction =
        (isObservationEvent(event) || isUserRejectObservation(event)) &&
        event.action_id
          ? (actionById.get(event.action_id) ?? null)
          : null;

      return (
        <StepDisclosureProvider
          key={stepKey}
          stepKey={stepKey}
          open={openRows.get(stepKey)}
          detailsOnly={detailsOnly}
          setRowOpen={setRowOpen}
        >
          <EventExpansionContext.Provider value={String(event.id ?? "")}>
            <EventMessage
              event={event}
              correspondingAction={correspondingAction}
              isLastMessage={messages.length - 1 === index}
              isInLast10Actions={messages.length - 1 - index < 10}
              suppressThought={suppressThought}
              suppressReasoning={groupedReasoningIds.has(
                isObservationEvent(event) || isUserRejectObservation(event)
                  ? event.action_id
                  : (event.id ?? ""),
              )}
              attribution={attributionByEventId?.get(event.id)}
              approvalById={approvalById}
              currentUserId={currentUserId}
              onApproveApproval={onApproveApproval}
              onRejectApproval={onRejectApproval}
              sharedComponents={sharedComponents}
            />
          </EventExpansionContext.Provider>
        </StepDisclosureProvider>
      );
    };

    const renderItem = (item: RenderedItem) => {
      if (item.kind === "single") {
        return (
          <React.Fragment key={`single-${getStepKey(item.event)}`}>
            {renderEventMessage(item.event, item.index, true)}
          </React.Fragment>
        );
      }

      if (item.kind === "thought") {
        return (
          <React.Fragment key={`thought-${item.action.id}`}>
            <ThoughtEventMessage
              event={item.action}
              attribution={attributionByEventId?.get(item.action.id)}
            />
          </React.Fragment>
        );
      }

      const groupKey = getGroupKey(item);
      const singleTool = getSingleToolEvent(item.events);
      const showSingleToolDetails =
        item.events.length === 1 && !item.reasoning?.length;
      const groupOpen =
        openRows.get(`group:${groupKey}`) ??
        item.events.some((event) => openRows.get(getStepKey(event)));
      const Reasoning =
        item.events.length === 0 ? ThinkingContent : CollapsibleThinking;

      return (
        <React.Fragment key={`group-${groupKey}`}>
          <EventGroup
            events={item.events}
            hasReasoning={!!item.reasoning?.length}
            allEvents={allEvents}
            actionById={actionById}
            isLive={isAgentRunning && renderedItemKey(item) === tailItemKey}
            open={groupOpen}
            onOpenChange={(open) => setRowOpen(`group:${groupKey}`, open)}
          >
            {[
              ...item.events.map((event) => {
                const idx = eventIndexes.get(event) ?? 0;
                return {
                  index: idx,
                  order: 1,
                  node: renderEventMessage(
                    event,
                    idx,
                    true,
                    event === singleTool && showSingleToolDetails,
                  ),
                };
              }),
              ...(item.reasoning ?? []).map((reasoning) => ({
                index: reasoning.index,
                order: 0,
                node: (
                  <Reasoning
                    key={`reasoning-${reasoning.id}`}
                    content={reasoning.text}
                    expansionId={`reasoning-${reasoning.id}`}
                  />
                ),
              })),
            ]
              .sort((a, b) => a.index - b.index || a.order - b.order)
              .map((entry) => entry.node)}
          </EventGroup>
        </React.Fragment>
      );
    };

    return (
      <>
        <div className="contents" data-testid="messages-list">
          {renderedItems.map((item, index) => {
            const itemKey = renderedItemKey(item);
            const trimsFollowingText = trimsAfterToolRow[index] ?? false;
            return (
              <div
                key={itemKey}
                data-row-key={itemKey}
                className={cn(
                  "contents",
                  trimsFollowingText && "[&>article]:mt-2",
                )}
              >
                <RowExpansionContext.Provider value={itemKey}>
                  {renderItem(item)}
                </RowExpansionContext.Provider>
              </div>
            );
          })}
        </div>

        {showThinkingLine && (
          <div
            className="mt-2 flex items-center gap-2 py-1 text-sm text-muted"
            data-testid="live-thinking"
            role="status"
          >
            <span>{t("思考中…", "Thinking")}</span>
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          </div>
        )}
      </>
    );
  },
  (prevProps, nextProps) =>
    prevProps.taskId === nextProps.taskId &&
    prevProps.isAgentRunning === nextProps.isAgentRunning &&
    prevProps.currentUserId === nextProps.currentUserId &&
    prevProps.messages.length === nextProps.messages.length &&
    prevProps.allEvents.length === nextProps.allEvents.length &&
    prevProps.attributionByEventId === nextProps.attributionByEventId &&
    prevProps.approvalById === nextProps.approvalById &&
    prevProps.sharedComponents === nextProps.sharedComponents &&
    getLastEventId(prevProps.messages) === getLastEventId(nextProps.messages) &&
    getLastEventId(prevProps.allEvents) ===
      getLastEventId(nextProps.allEvents) &&
    getLastEvent(prevProps.messages) === getLastEvent(nextProps.messages) &&
    getLastEvent(prevProps.allEvents) === getLastEvent(nextProps.allEvents),
);

Messages.displayName = "Messages";
