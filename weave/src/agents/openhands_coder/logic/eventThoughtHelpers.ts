import type { ActionEvent, OpenHandsEvent, ThinkingBlock } from "../types/ohEvents";
import {
  isActionEvent,
  isObservationEvent,
  isUserRejectObservation,
} from "../types/typeGuards";

/** Index the retained history once for grouping, summaries, and event cards. */
export const buildActionById = (events: OpenHandsEvent[]) => {
  const actions = new Map<string, ActionEvent>();
  for (const event of events) {
    if (isActionEvent(event)) actions.set(event.id, event);
  }
  return actions;
};

/**
 * Returns the displayable thought text of an `ActionEvent`, or an empty
 * string if the event has no usable thought content.
 */
export const getActionThoughtText = (action: ActionEvent): string =>
  action.thought
    .filter((t) => t.type === "text")
    .map((t) => t.text)
    .join("\n");

/**
 * Extracts extended thinking / reasoning content from an `ActionEvent`.
 *
 * Prefers `reasoning_content`; falls back to `thinking_blocks`.
 */
export const getReasoningContent = (
  action: Partial<Pick<ActionEvent, "reasoning_content" | "thinking_blocks">>,
): string => {
  if (action.reasoning_content) {
    return action.reasoning_content;
  }

  if (action.thinking_blocks?.length) {
    return action.thinking_blocks
      .filter((b): b is ThinkingBlock => b.type === "thinking")
      .map((b) => b.thinking)
      .join("\n\n");
  }

  return "";
};

export const hasNonEmptyThought = (action: ActionEvent): boolean =>
  getActionThoughtText(action).trim().length > 0;

/**
 * Splits a leading `<think>…</think>` reasoning block out of assistant content
 * so it renders in the collapsible thinking section, not the message bubble.
 */
export const splitInlineThink = (
  content: string,
  options?: { streaming?: boolean },
): { reasoning: string; message: string } => {
  const OPEN = "<think>";
  const CLOSE = "</think>";

  const leading = content.replace(/^\s+/, "");
  if (!leading.startsWith(OPEN)) {
    return { reasoning: "", message: content };
  }

  const afterOpen = leading.slice(OPEN.length);
  const close = afterOpen.indexOf(CLOSE);

  if (close === -1) {
    return options?.streaming
      ? { reasoning: afterOpen.trim(), message: "" }
      : { reasoning: "", message: content };
  }

  return {
    reasoning: afterOpen.slice(0, close).trim(),
    message: afterOpen.slice(close + CLOSE.length).trim(),
  };
};

/**
 * Find the `ActionEvent` whose thought should be rendered alongside the
 * given UI event. `ThinkAction` is excluded because its thought IS the
 * action body.
 */
export const getThoughtSourceAction = (
  event: OpenHandsEvent,
  allEvents: OpenHandsEvent[],
  actionById?: ReadonlyMap<string, ActionEvent>,
): ActionEvent | null => {
  if (isActionEvent(event)) {
    if (event.action.kind === "ThinkAction") return null;
    return hasNonEmptyThought(event) ? event : null;
  }

  if (isObservationEvent(event) || isUserRejectObservation(event)) {
    const action = actionById
      ? actionById.get(event.action_id ?? "")
      : allEvents.find(
          (e): e is ActionEvent => isActionEvent(e) && e.id === event.action_id,
        );
    if (!action) return null;
    if (action.action.kind === "ThinkAction") return null;
    return hasNonEmptyThought(action) ? action : null;
  }

  return null;
};
