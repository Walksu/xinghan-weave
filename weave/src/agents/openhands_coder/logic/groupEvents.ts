import type {
  ActionEvent,
  FileEditorAction,
  FileEditorObservation,
  MessageEvent,
  ObservationEvent,
  OpenHandsEvent,
  SkillReadyEvent,
  SkillReadyItem,
  StrReplaceEditorAction,
  StrReplaceEditorObservation,
  TextContent,
} from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isAgentErrorEvent,
  isConversationStateUpdateEvent,
  isGoalConversationStateUpdateEvent,
  isHookExecutionEvent,
  isMessageEvent,
  isObservationEvent,
  isPlanningFileEditorObservationEvent,
  isStreamingDeltaEvent,
  isUserMessageEvent,
  isUserRejectObservation,
  isWeaveEvent,
} from "../types/typeGuards";
import { isMarkdownFilePath } from "../utils/fileValidation";
import {
  buildActionById,
  getReasoningContent,
  getThoughtSourceAction,
  splitInlineThink,
} from "./eventThoughtHelpers";

/**
 * Minimum run-length before consecutive actions get folded into a single
 * collapsible group.
 */
export const EVENT_GROUP_MIN_SIZE = 2;

const FILE_EDITOR_ACTION_KINDS = new Set([
  "FileEditorAction",
  "StrReplaceEditorAction",
]);
const FILE_EDITOR_OBSERVATION_KINDS = new Set([
  "FileEditorObservation",
  "StrReplaceEditorObservation",
]);

/**
 * Stable key for a step. An action and the observation or rejection that
 * replaces it share their tool call; other events keep their own id.
 */
export const getStepKey = (event: OpenHandsEvent): string =>
  isActionEvent(event) ||
  isObservationEvent(event) ||
  isUserRejectObservation(event) ||
  isACPToolCallEvent(event)
    ? `call:${event.tool_call_id}`
    : String(event.id);

function getFileEditorEventPath(
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
): string | null {
  if (isActionEvent(event) && FILE_EDITOR_ACTION_KINDS.has(event.action.kind)) {
    return (
      (event as ActionEvent<FileEditorAction | StrReplaceEditorAction>).action
        .path || null
    );
  }
  if (
    isObservationEvent(event) &&
    FILE_EDITOR_OBSERVATION_KINDS.has(event.observation.kind)
  ) {
    const path = (
      event as ObservationEvent<
        FileEditorObservation | StrReplaceEditorObservation
      >
    ).observation.path;
    if (path) return path;
    if (
      correspondingAction &&
      FILE_EDITOR_ACTION_KINDS.has(correspondingAction.action.kind)
    ) {
      return (
        (
          correspondingAction as ActionEvent<
            FileEditorAction | StrReplaceEditorAction
          >
        ).action.path || null
      );
    }
  }
  return null;
}

function getFileEditorEventCommand(
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
): string | null {
  if (isActionEvent(event) && FILE_EDITOR_ACTION_KINDS.has(event.action.kind)) {
    return (
      (event as ActionEvent<FileEditorAction | StrReplaceEditorAction>).action
        .command || null
    );
  }
  if (
    isObservationEvent(event) &&
    FILE_EDITOR_OBSERVATION_KINDS.has(event.observation.kind)
  ) {
    const command = (
      event as ObservationEvent<
        FileEditorObservation | StrReplaceEditorObservation
      >
    ).observation.command;
    if (command) return command;
    if (
      correspondingAction &&
      FILE_EDITOR_ACTION_KINDS.has(correspondingAction.action.kind)
    ) {
      return (
        (
          correspondingAction as ActionEvent<
            FileEditorAction | StrReplaceEditorAction
          >
        ).action.command || null
      );
    }
  }
  return null;
}

export function isMarkdownFileEditorEvent(
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
): boolean {
  const path = getFileEditorEventPath(event, correspondingAction);
  const command = getFileEditorEventCommand(event, correspondingAction);
  return Boolean(path && command === "create" && isMarkdownFilePath(path));
}

// =============================================================================
// Skill Ready & Message Parsing Helpers (pure TS, no React dependency)
// =============================================================================

function extractAllText(extendedContent: TextContent[]): string {
  return extendedContent
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("");
}

const extractExtraInfoBlocks = (text: string): string[] => {
  const blockRegex = /<EXTRA_INFO>([\s\S]*?)<\/EXTRA_INFO>/gi;
  return Array.from(text.matchAll(blockRegex), (match) =>
    match[1].trim(),
  ).filter(Boolean);
};

const getExtraInfoBlocks = (extendedContent?: TextContent[]): string[] => {
  if (!extendedContent) return [];
  return extractExtraInfoBlocks(extractAllText(extendedContent));
};

export const getSkillReadyItems = (
  activatedSkills: string[],
  extendedContent: TextContent[],
): SkillReadyItem[] => {
  const extraInfoBlocks = getExtraInfoBlocks(extendedContent);
  if (activatedSkills && activatedSkills.length > 0) {
    return activatedSkills.map((skill, index) => ({
      name: skill,
      content: extraInfoBlocks[index] ?? "",
    }));
  }
  return extraInfoBlocks.map((block, index) => ({
    name: `Extended Content ${index + 1}`,
    content: block,
  }));
};

export const getSkillReadyContent = (
  activatedSkills: string[],
  extendedContent: TextContent[],
): string => {
  const extraInfoBlocks = getExtraInfoBlocks(extendedContent);
  if (activatedSkills && activatedSkills.length > 0) {
    let content = `\n\n**Triggered Skill Knowledge:**`;
    activatedSkills.forEach((skill, index) => {
      content += `\n\n- **${skill}**`;
      if (extraInfoBlocks[index]) {
        content += `\n\n${extraInfoBlocks[index]}`;
      }
    });
    return content;
  }
  if (extraInfoBlocks.length > 0) {
    return `\n\n**Extended Content:**\n\n${extraInfoBlocks.join("\n\n")}`;
  }
  return "";
};

export const shouldShowSkillReadyEvent = (
  messageEvent: MessageEvent,
): boolean => {
  const hasActivatedSkills = (messageEvent.activated_skills?.length ?? 0) > 0;
  const hasExtendedContent = (messageEvent.extended_content ?? []).some(
    (content) => content.type === "text" && content.text.trim().length > 0,
  );
  return hasActivatedSkills && hasExtendedContent;
};

export const createSkillReadyEvent = (
  userEvent: MessageEvent,
): SkillReadyEvent => {
  const activatedSkills = userEvent.activated_skills || [];
  const extendedContent = userEvent.extended_content || [];

  if (activatedSkills.length === 0 && extendedContent.length === 0) {
    throw new Error(
      "Cannot create skill ready event without activated skills or extended content",
    );
  }

  return {
    id: `${userEvent.id}-skill-ready`,
    timestamp: userEvent.timestamp,
    source: "agent",
    _isSkillReadyEvent: true,
    _skillReadyContent: getSkillReadyContent(activatedSkills, extendedContent),
    _skillReadyItems: getSkillReadyItems(activatedSkills, extendedContent),
  };
};

export const parseMessageFromEvent = (event: MessageEvent): string => {
  const message = event.llm_message;
  if (!message?.content) {
    return "";
  }

  let textContent = "";
  if (Array.isArray(message.content)) {
    textContent = message.content
      .filter((content): content is TextContent => content.type === "text")
      .map((content) => content.text)
      .join("\n");
  } else if (typeof message.content === "string") {
    textContent = message.content;
  }

  const hasImages =
    Array.isArray(message.content) &&
    message.content.some((content) => content.type === "image");

  if (!hasImages) {
    return textContent;
  }

  const delimiters = [
    "\n\nFiles:\n",
    "\n\nAttached files:\n",
    "\n\n[Attached file:",
  ];
  for (const delimiter of delimiters) {
    if (textContent.includes(delimiter)) {
      return textContent.split(delimiter)[0];
    }
  }
  return textContent;
};

// =============================================================================
// Render Filtering Helpers
// =============================================================================

const GOAL_REPROMPT_PREFIXES = [
  "The goal is NOT yet complete (audit iteration",
  "Resuming a goal that was paused or interrupted.",
];

const CORRECTIVE_NUDGE_PREFIX =
  "Your last response did not include a function call or a message.";

const STOP_HOOK_FEEDBACK_PREFIX = "[Stop hook feedback]";

const TOOL_RESULT_PREFIXES = [
  "[Child conversation result]",
  "[Secret request result]",
  "[AskUser answer]",
];

const userMessageText = (event: MessageEvent): string | null => {
  if (event.llm_message?.role !== "user") return null;
  const content = event.llm_message.content;
  return Array.isArray(content)
    ? content
        .filter((c): c is TextContent => c.type === "text")
        .map((c) => c.text)
        .join("\n")
    : "";
};

const isGoalLoopReprompt = (event: MessageEvent): boolean => {
  const text = userMessageText(event);
  if (text === null) return false;
  return GOAL_REPROMPT_PREFIXES.some((prefix) => text.startsWith(prefix));
};

const environmentMessageStartsWith = (
  event: MessageEvent,
  prefix: string,
): boolean =>
  event.source === "environment" &&
  (userMessageText(event)?.startsWith(prefix) ?? false);

export const isCorrectiveNudge = (event: MessageEvent): boolean =>
  environmentMessageStartsWith(event, CORRECTIVE_NUDGE_PREFIX);

const isStopHookFeedback = (event: MessageEvent): boolean =>
  environmentMessageStartsWith(event, STOP_HOOK_FEEDBACK_PREFIX);

const isToolResult = (event: MessageEvent): boolean => {
  const text = userMessageText(event);
  return (
    text !== null &&
    TOOL_RESULT_PREFIXES.some((prefix) => text.startsWith(prefix))
  );
};

export const isReactionResult = (event: OpenHandsEvent): boolean =>
  isObservationEvent(event) &&
  event.observation.kind === "ReactionObservation" &&
  !(event.observation as { is_error?: boolean }).is_error;

export const isMessageEditResult = (event: OpenHandsEvent): boolean =>
  isObservationEvent(event) &&
  event.observation.kind === "EditMessageObservation" &&
  !(event.observation as { is_error?: boolean }).is_error;

export const shouldRenderEvent = (event: OpenHandsEvent): boolean => {
  if (isWeaveEvent(event)) {
    return true;
  }

  if (isConversationStateUpdateEvent(event)) {
    return isGoalConversationStateUpdateEvent(event) && !event.value.active;
  }

  if (isActionEvent(event)) {
    const actionType = event.action.kind;
    if (!actionType) return false;
    if (actionType === "ExecuteBashAction" && event.source === "user") {
      return false;
    }
    if (actionType === "PlanningFileEditorAction") {
      return false;
    }
    if (actionType === "SwitchLLMAction") {
      return false;
    }
    return true;
  }

  if (isObservationEvent(event)) {
    if (
      (event.observation.kind === "SwitchLLMObservation" ||
        event.observation.kind === "ClassifyAndSwitchLLMObservation") &&
      !event.observation.is_error
    ) {
      return false;
    }
    return true;
  }

  if (isUserRejectObservation(event)) {
    return true;
  }

  if (isMessageEvent(event)) {
    return (
      !isGoalLoopReprompt(event) &&
      !isToolResult(event) &&
      !isStopHookFeedback(event)
    );
  }

  if (isAgentErrorEvent(event)) {
    return true;
  }

  if (isHookExecutionEvent(event)) {
    return true;
  }

  if (isACPToolCallEvent(event)) {
    return true;
  }

  if (isStreamingDeltaEvent(event)) {
    return event.content !== null || event.reasoning_content !== null;
  }

  return false;
};

export const hasUserEvent = (events: OpenHandsEvent[]) =>
  events.some((event) => event.source === "user");

export const canAnchorAfterEvent = (event: OpenHandsEvent): boolean =>
  shouldRenderEvent(event) &&
  !isReactionResult(event) &&
  !isMessageEditResult(event);

// =============================================================================
// Event Grouping
// =============================================================================

export const isGroupableEvent = (
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
): boolean => {
  if (isWeaveEvent(event)) {
    return false;
  }

  if (isActionEvent(event)) {
    const { kind } = event.action;
    if (kind === "FinishAction") {
      return false;
    }
    if (isMarkdownFileEditorEvent(event, correspondingAction)) {
      return false;
    }
    return true;
  }

  if (isObservationEvent(event)) {
    if (isPlanningFileEditorObservationEvent(event)) {
      return false;
    }
    if (isMarkdownFileEditorEvent(event, correspondingAction)) {
      return false;
    }
    if (
      event.observation.kind === "TaskTrackerObservation" ||
      event.observation.kind === "AskUserObservation"
    ) {
      return false;
    }
    return true;
  }

  if (isACPToolCallEvent(event)) return event.status !== "failed";

  if (isHookExecutionEvent(event)) {
    return event.success || event.blocked;
  }

  if (isUserRejectObservation(event)) {
    return correspondingAction ? isGroupableEvent(correspondingAction) : true;
  }

  return false;
};

export type RenderedItem =
  | { kind: "single"; event: OpenHandsEvent; index: number }
  | { kind: "thought"; action: ActionEvent; index: number }
  | {
      kind: "group";
      events: OpenHandsEvent[];
      startIndex: number;
      reasoning?: { id: string; text: string; index: number }[];
    };

export const getGroupKey = (
  item: Extract<RenderedItem, { kind: "group" }>,
): string => {
  const reasoning = item.reasoning?.[0];
  if (reasoning && reasoning.index <= item.startIndex) return reasoning.id;
  const first = item.events[0];
  const eventKey =
    first &&
    (isObservationEvent(first) || isUserRejectObservation(first)
      ? (first.action_id ?? first.id)
      : isACPToolCallEvent(first)
        ? `call:${first.tool_call_id}`
        : first.id);
  return eventKey ?? `group-${item.startIndex}`;
};

export const renderedItemKey = (item: RenderedItem): string => {
  if (item.kind === "single") return `single-${getStepKey(item.event)}`;
  if (item.kind === "thought") return `thought-${item.action.id}`;
  return `group-${getGroupKey(item)}`;
};

export const isToolRowItem = (item: RenderedItem): boolean => {
  if (item.kind === "group") return true;
  if (item.kind !== "single") return false;

  const { event } = item;

  if (isWeaveEvent(event)) return false;
  if (isAgentErrorEvent(event)) return false;
  if (isHookExecutionEvent(event)) return true;
  if (isACPToolCallEvent(event)) return true;
  if (isUserRejectObservation(event)) return true;
  if (isObservationEvent(event)) {
    return !isPlanningFileEditorObservationEvent(event);
  }
  if (isActionEvent(event)) {
    return (
      event.action.kind !== "FinishAction" &&
      event.action.kind !== "ThinkAction"
    );
  }
  if (isUserMessageEvent(event) && shouldShowSkillReadyEvent(event)) {
    return true;
  }
  return false;
};

/**
 * Walk a list of UI events and bucket consecutive groupable events into
 * `group` items. Anything that breaks the run, or runs shorter than
 * `minSize` (`EVENT_GROUP_MIN_SIZE = 2` by default), is emitted as `single` items.
 *
 * Whenever a groupable event carries an agent thought (or its corresponding action
 * does), the thought is hoisted out as its own `thought` `RenderedItem`, the
 * current run is flushed, and a new run starts with the event itself.
 * Extended reasoning (`reasoning_content` / `thinking_blocks` / inline `<think>`)
 * is folded into `group.reasoning`.
 */
export const groupEvents = (
  events: OpenHandsEvent[],
  minSize: number = EVENT_GROUP_MIN_SIZE,
  allEvents: OpenHandsEvent[] = events,
  trailingMinSize: number = minSize,
  actionById: ReadonlyMap<string, ActionEvent> = buildActionById(allEvents),
): RenderedItem[] => {
  if (minSize < 1 || trailingMinSize < 1) {
    throw new Error("minSize must be at least 1");
  }

  const items: RenderedItem[] = [];
  const emittedThoughtActionIds = new Set<string>();
  const runReasoningIds = new Set<string>();
  let run: Omit<Extract<RenderedItem, { kind: "group" }>, "kind"> | null = null;
  const startRun = (index: number) => {
    if (!run) run = { events: [], startIndex: index };
    return run;
  };

  const flushRun = (size = minSize) => {
    if (!run) return;
    const loneBlockedHook =
      !run.reasoning?.length &&
      run.events.length === 1 &&
      isHookExecutionEvent(run.events[0]) &&
      run.events[0].blocked;
    if (!loneBlockedHook && (run.reasoning?.length || run.events.length >= size)) {
      items.push({
        kind: "group",
        ...run,
      });
    } else {
      run.events.forEach((event, offset) => {
        items.push({ kind: "single", event, index: run!.startIndex + offset });
      });
    }
    run = null;
    runReasoningIds.clear();
  };

  events.forEach((event, index) => {
    if (
      (isMessageEvent(event) && event.source === "agent") ||
      isStreamingDeltaEvent(event)
    ) {
      const streaming = isStreamingDeltaEvent(event);
      const { reasoning: inline, message } = splitInlineThink(
        streaming ? (event.content ?? "") : parseMessageFromEvent(event),
        { streaming },
      );
      const reasoning = [
        streaming
          ? event.reasoning_content
          : getReasoningContent(event.llm_message),
        inline,
      ]
        .filter(Boolean)
        .join("\n\n");
      if (reasoning) {
        const current = startRun(index);
        (current.reasoning ??= []).push({
          id: event.id,
          text: reasoning,
          index,
        });
        runReasoningIds.add(event.id);
      }
      const hasVisiblePayload =
        isMessageEvent(event) &&
        (event.critic_result != null ||
          (Array.isArray(event.llm_message.content) &&
            event.llm_message.content.some(
              (content) =>
                content.type === "image" && content.image_urls.length > 0,
            )));
      if (!message.trim() && !hasVisiblePayload && (streaming || reasoning)) {
        return;
      }
    }

    const correspondingAction =
      isObservationEvent(event) || isUserRejectObservation(event)
        ? actionById.get(event.action_id ?? "")
        : undefined;

    const keepNarration = () => {
      const thoughtAction = getThoughtSourceAction(
        event,
        allEvents,
        actionById,
      );
      if (thoughtAction && !emittedThoughtActionIds.has(thoughtAction.id)) {
        flushRun();
        emittedThoughtActionIds.add(thoughtAction.id);
        items.push({ kind: "thought", action: thoughtAction, index });
      }
      const reasoningAction = isActionEvent(event)
        ? event
        : correspondingAction;
      const reasoning = reasoningAction
        ? getReasoningContent(reasoningAction)
        : "";
      if (reasoning && reasoningAction) {
        const current = startRun(index);
        if (!runReasoningIds.has(reasoningAction.id)) {
          (current.reasoning ??= []).push({
            id: reasoningAction.id,
            text: reasoning,
            index,
          });
          runReasoningIds.add(reasoningAction.id);
        }
      }
    };

    if (isReactionResult(event) || isMessageEditResult(event)) {
      keepNarration();
      return;
    }

    if (isGroupableEvent(event, correspondingAction)) {
      keepNarration();
      if (!run) run = { events: [], startIndex: index };
      run.events.push(event);
    } else {
      if (
        isObservationEvent(event) &&
        event.observation.kind === "AskUserObservation"
      ) {
        keepNarration();
      }
      flushRun();
      items.push({ kind: "single", event, index });
    }
  });

  flushRun(trailingMinSize);
  return items;
};
