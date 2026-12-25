import React from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Sparkles,
  X,
} from "lucide-react";
import { useI18n } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import {
  getACPToolCallResult,
  getEventContent,
  getObservationResult,
  isMarkdownFileEditorEvent,
  type ObservationResultStatus,
} from "../logic/eventContentHelpers";
import { usePersistentExpansion } from "../stores/useExpansionStore";
import type {
  ActionEvent,
  InvokeSkillObservation,
  ObservationEvent,
  OpenHandsEvent,
  SkillReadyEvent,
  SkillReadyItem,
  TaskTrackerObservation,
} from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isObservationEvent,
  isSkillReadyEvent,
  isUserRejectObservation,
} from "../types/typeGuards";
import { cn } from "../utils/cn";
import {
  CollapsibleThinking,
  DisclosureCaret,
  StepThinking,
} from "./CollapsibleThinking";
import { useStandaloneEventRowClass } from "./IsInEventGroupContext";
import { useEventExpansionKey, useRowExpansionKey } from "./RowExpansionContext";
import {
  StepDisclosureContext,
  useStepDisclosure,
} from "./StepDisclosureContext";
import { TaskTrackingObservationContent } from "./TaskTrackingList";
import { resolveToolBody } from "./ToolVisualizers";

// =============================================================================
// Timestamp Helpers
// =============================================================================

const TIMESTAMP_HOVER_DELAY_MS = 700;

function parseEventTimestamp(timestamp?: string): Date | null {
  if (!timestamp) return null;
  const trimmed = timestamp.trim();
  if (!trimmed) return null;
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    return null;
  }
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const date = new Date(hasZone ? trimmed : `${trimmed}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatEventTimestamp(
  timestamp?: string,
  locale?: string,
): string | null {
  if (!timestamp) return null;
  const date = parseEventTimestamp(timestamp);
  if (!date) {
    const trimmed = timestamp.trim();
    return trimmed || null;
  }
  return date.toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function useTimestampHover() {
  const [isVisible, setIsVisible] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const show = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setIsVisible(true),
      TIMESTAMP_HOVER_DELAY_MS,
    );
  }, []);

  const hide = React.useCallback(() => {
    clearTimeout(timer.current);
    setIsVisible(false);
  }, []);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  return { isVisible, show, hide };
}

// =============================================================================
// SuccessIndicator
// =============================================================================

export interface SuccessIndicatorProps {
  status: ObservationResultStatus;
}

export function SuccessIndicator({ status }: SuccessIndicatorProps) {
  const { t } = useI18n();

  if (status === "success") {
    return (
      <span
        className="ml-2 inline-flex flex-shrink-0 items-center text-status-success"
        title={t("执行成功", "Success")}
        aria-label={t("执行成功", "Success")}
      >
        <Check data-testid="status-icon" className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (status === "error") {
    return (
      <span
        className="ml-2 inline-flex flex-shrink-0 items-center text-status-error"
        title={t("执行失败", "Error")}
        aria-label={t("执行失败", "Error")}
      >
        <X data-testid="status-icon" className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span
      className="ml-2 inline-flex flex-shrink-0 items-center text-warning"
      title={t("执行超时", "Timeout")}
      aria-label={t("执行超时", "Timeout")}
    >
      <Clock data-testid="status-icon" className="h-3.5 w-3.5" />
    </span>
  );
}

// =============================================================================
// SkillReadyContentList
// =============================================================================

function SkillReadyItemRow({ item }: { item: SkillReadyItem }) {
  const expansionKey = useEventExpansionKey(`skill-${item.name}`);
  const [isExpanded, toggleExpanded] = usePersistentExpansion(
    expansionKey,
    false,
  );

  return (
    <div className="overflow-hidden rounded-md border border-border-subtle">
      <button
        type="button"
        onClick={() => toggleExpanded()}
        className="flex w-full cursor-pointer items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-tertiary"
      >
        <span className="text-muted">
          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
        <span className="text-sm font-normal text-foreground">{item.name}</span>
      </button>

      {isExpanded && item.content && (
        <>
          <hr className="border-border-subtle" />
          <div className="bg-surface-raised px-3 py-2 text-xs text-foreground">
            <MarkdownRenderer compact>{item.content}</MarkdownRenderer>
          </div>
        </>
      )}
    </div>
  );
}

function SkillReadyContentList({
  items,
  title,
}: {
  items: SkillReadyItem[];
  title: string;
}) {
  return (
    <div className="mt-1 flex flex-col gap-1">
      <span className="px-2 py-1 text-sm font-bold text-foreground">
        {title}
      </span>
      {items.map((item) => (
        <SkillReadyItemRow key={item.name} item={item} />
      ))}
    </div>
  );
}

// =============================================================================
// GenericEventMessage
// =============================================================================

export interface GenericEventMessageProps {
  title: React.ReactNode;
  details: string | React.ReactNode;
  success?: ObservationResultStatus;
  initiallyExpanded?: boolean;
  /** Where to place the expand/collapse chevron relative to the title. */
  chevronPosition?: "before" | "after";
  /** Extra content rendered at the end of the title row (right side). */
  titleTrailing?: React.ReactNode;
  /** Optional icon rendered before the title text. */
  titleIcon?: React.ReactNode;
  timestamp?: string;
  disclosureId?: string;
  className?: string;
}

export function GenericEventMessage({
  title,
  details,
  success,
  initiallyExpanded = false,
  chevronPosition = "after",
  titleTrailing,
  titleIcon,
  timestamp,
  disclosureId,
  className,
}: GenericEventMessageProps) {
  const { t, lang } = useI18n();
  const persistedDisclosureKey = useRowExpansionKey(disclosureId ?? "details");
  const [showDetails, toggleDetails] = useStepDisclosure(
    initiallyExpanded,
    persistedDisclosureKey,
  );
  const disclosure = React.useContext(StepDisclosureContext);
  const detailsOnly = disclosure?.detailsOnly;

  React.useEffect(() => {
    if (detailsOnly && disclosure.open !== true) {
      disclosure.setOpen(true);
    }
  }, [detailsOnly, disclosure]);

  const [hasFocusWithin, setHasFocusWithin] = React.useState(false);
  const timestampLabel = formatEventTimestamp(timestamp, lang);
  const {
    isVisible: isHovered,
    show: startHover,
    hide: endHover,
  } = useTimestampHover();

  const hasDetails =
    details !== null &&
    details !== undefined &&
    (typeof details !== "string" || details.trim().length > 0);

  const chevron = hasDetails ? (
    <button
      type="button"
      onClick={(event) => {
        toggleDetails();
        if (event.detail > 0) {
          endHover();
          event.currentTarget.blur();
        }
      }}
      className="cursor-pointer text-left"
      aria-label={
        showDetails ? t("收起", "Collapse") : t("展开", "Expand")
      }
      aria-expanded={showDetails}
    >
      <DisclosureCaret
        open={showDetails}
        className={chevronPosition === "after" ? "ml-2" : "mr-2"}
      />
    </button>
  ) : null;

  const handleTitleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!hasDetails) return;
    if ((event.target as HTMLElement).closest("a, button, input")) return;
    if (window.getSelection()?.type === "Range") return;
    endHover();
    toggleDetails();
  };

  const titleContent = (
    <div
      data-testid="generic-event-message-title"
      title={timestampLabel ?? undefined}
      className={cn(
        "relative flex min-w-0 items-center",
        hasDetails && "cursor-pointer",
      )}
      onClick={handleTitleClick}
      onMouseEnter={startHover}
      onMouseLeave={endHover}
      onFocusCapture={() => setHasFocusWithin(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setHasFocusWithin(false);
        }
      }}
    >
      {chevronPosition === "before" && chevron}
      {titleIcon}
      <span className="min-w-0 truncate">{title}</span>
      {chevronPosition === "after" && chevron}
      {timestampLabel && (isHovered || hasFocusWithin) && (
        <span
          role="tooltip"
          className="pointer-events-none absolute -top-7 left-0 z-30 whitespace-nowrap rounded-md bg-contrast px-2 py-0.5 text-2xs font-medium text-contrast-foreground shadow-md"
        >
          <time dateTime={timestamp}>{timestampLabel}</time>
        </span>
      )}
    </div>
  );

  const titleRow = (
    <div className="flex min-w-0 items-center justify-between font-normal text-muted">
      {titleContent}
      <div className="flex shrink-0 items-center">
        {titleTrailing}
        {success && <SuccessIndicator status={success} />}
      </div>
    </div>
  );

  return (
    <div
      className={cn(
        "my-1 flex w-full flex-col gap-1.5 py-1 text-sm",
        className,
      )}
    >
      {!detailsOnly && titleRow}
      {(detailsOnly || (showDetails && hasDetails)) && (
        <div
          className={cn(
            "flex flex-col gap-1.5",
            !detailsOnly && "ml-1 border-l border-border-subtle pl-3",
          )}
        >
          <StepDisclosureContext.Provider value={null}>
            {typeof details === "string" ? (
              <MarkdownRenderer>{details}</MarkdownRenderer>
            ) : (
              details
            )}
          </StepDisclosureContext.Provider>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// GenericEventMessageWrapper
// =============================================================================

export interface GenericEventMessageWrapperProps {
  event: OpenHandsEvent | SkillReadyEvent;
  isLastMessage?: boolean;
  correspondingAction?: ActionEvent;
  /** The model's reasoning for this step, shown inside the step's details. */
  reasoning?: string;
}

function getInvokeSkillItems(
  event: ObservationEvent<InvokeSkillObservation>,
): SkillReadyItem[] {
  const text = (event.observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n")
    .trim();
  if (!event.observation.skill_name && !text) return [];
  return [
    {
      name: event.observation.skill_name || event.tool_name,
      content: text,
    },
  ];
}

function getSkillKnowledge(
  event: OpenHandsEvent | SkillReadyEvent,
  t: (zh: string, en: string) => string,
): { items: SkillReadyItem[]; title: string } | null {
  if (isSkillReadyEvent(event)) {
    return event._skillReadyItems.length > 0
      ? {
          items: event._skillReadyItems,
          title: t("已触发技能知识：", "Triggered Skill Knowledge:"),
        }
      : null;
  }
  if (
    isObservationEvent(event) &&
    event.observation.kind === "InvokeSkillObservation"
  ) {
    const items = getInvokeSkillItems(
      event as ObservationEvent<InvokeSkillObservation>,
    );
    return items.length > 0
      ? {
          items,
          title: t("已调用技能知识：", "Invoked Skill Knowledge:"),
        }
      : null;
  }
  return null;
}

export function GenericEventMessageWrapper({
  event,
  correspondingAction,
  reasoning = "",
}: GenericEventMessageWrapperProps) {
  const { t, lang } = useI18n();
  const standaloneRowClass = useStandaloneEventRowClass();
  const { title, details } = getEventContent(event, correspondingAction, {
    lang,
    resolveBody: (ev, act) => resolveToolBody(ev, lang, act),
  });

  // TaskTrackerObservation with plan task list has its own structured rendering
  if (
    !isSkillReadyEvent(event) &&
    isObservationEvent(event) &&
    event.observation.kind === "TaskTrackerObservation"
  ) {
    const taskObs = event as ObservationEvent<TaskTrackerObservation>;
    if (
      taskObs.observation.command === "plan" &&
      taskObs.observation.task_list.length > 0
    ) {
      return (
        <div className={cn("my-1 w-full", standaloneRowClass)}>
          <CollapsibleThinking
            content={reasoning}
            expansionId={`reasoning-${event.id}`}
          />
          <TaskTrackingObservationContent event={taskObs} />
        </div>
      );
    }
  }

  let success: ObservationResultStatus | undefined;
  if (isSkillReadyEvent(event)) {
    success = "success";
  } else if (isObservationEvent(event)) {
    success = getObservationResult(event);
  } else if (isACPToolCallEvent(event)) {
    success = getACPToolCallResult(event);
  }

  const skillKnowledge = getSkillKnowledge(event, t);
  const stepDetails = skillKnowledge ? (
    <SkillReadyContentList
      items={skillKnowledge.items}
      title={skillKnowledge.title}
    />
  ) : (
    details
  );

  const bodyDetails = reasoning.trim() ? (
    <div className="flex flex-col gap-2">
      <StepThinking content={reasoning} />
      {typeof stepDetails === "string" ? (
        <MarkdownRenderer>{stepDetails}</MarkdownRenderer>
      ) : (
        stepDetails
      )}
    </div>
  ) : (
    stepDetails
  );

  const initiallyExpanded =
    !isSkillReadyEvent(event) &&
    isMarkdownFileEditorEvent(event, correspondingAction);

  return (
    <GenericEventMessage
      title={title}
      details={bodyDetails}
      success={success}
      initiallyExpanded={initiallyExpanded}
      timestamp={event.timestamp}
      className={standaloneRowClass}
      titleTrailing={
        !isSkillReadyEvent(event) && isUserRejectObservation(event) ? (
          <span
            data-testid="rejected-indicator"
            className="ml-2 flex-shrink-0 text-danger"
          >
            {t("已拒绝", "Rejected")}
          </span>
        ) : undefined
      }
      titleIcon={
        skillKnowledge ? (
          <Sparkles className="mr-2 h-4 w-4 flex-shrink-0 text-muted" />
        ) : undefined
      }
    />
  );
}
