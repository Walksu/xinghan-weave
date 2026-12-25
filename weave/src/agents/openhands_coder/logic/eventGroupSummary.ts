import type { Language } from "../../../services/i18n";
import type { ActionEvent, OpenHandsEvent } from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isHookExecutionEvent,
  isObservationEvent,
  isUserRejectObservation,
} from "../types/typeGuards";
import { buildActionById } from "./eventThoughtHelpers";

export type StepKind = "command" | "read" | "edit" | "search" | "hook" | "tool";

export const STEP_KIND_KEYS: Record<StepKind, string> = {
  command: "EVENT_GROUP$RAN_COMMANDS",
  read: "EVENT_GROUP$READ_FILES",
  edit: "EVENT_GROUP$MADE_EDITS",
  search: "EVENT_GROUP$RAN_SEARCHES",
  hook: "EVENT_GROUP$RAN_HOOKS",
  tool: "EVENT_GROUP$USED_TOOLS",
};

const kindFromName = (kind: string, command?: unknown): StepKind => {
  switch (kind) {
    case "ExecuteBashAction":
    case "TerminalAction":
    case "ExecuteBashObservation":
    case "TerminalObservation":
      return "command";
    case "FileEditorAction":
    case "StrReplaceEditorAction":
    case "FileEditorObservation":
    case "StrReplaceEditorObservation":
      return command === "view" ? "read" : "edit";
    case "GrepAction":
    case "GlobAction":
    case "GrepObservation":
    case "GlobObservation":
      return "search";
    default:
      return "tool";
  }
};

const getStepKind = (
  event: OpenHandsEvent,
  actionById: ReadonlyMap<string, ActionEvent>,
): StepKind => {
  if (isHookExecutionEvent(event)) return "hook";
  if (isACPToolCallEvent(event)) {
    switch (event.tool_kind) {
      case "execute":
        return "command";
      case "read":
        return "read";
      case "edit":
      case "delete":
      case "move":
        return "edit";
      case "search":
        return "search";
      default:
        return "tool";
    }
  }
  if (isActionEvent(event)) {
    return kindFromName(
      event.action.kind,
      "command" in event.action ? event.action.command : undefined,
    );
  }
  if (isObservationEvent(event) || isUserRejectObservation(event)) {
    const action = actionById.get(event.action_id ?? "");
    if (action) return getStepKind(action, actionById);
    if (isObservationEvent(event)) {
      const { observation } = event;
      return kindFromName(
        observation.kind,
        "command" in observation ? observation.command : undefined,
      );
    }
  }
  return "tool";
};

/**
 * Counts a group's steps by what they did ("Ran 3 commands", "Read 2 files"),
 * in order of first appearance, as key/count pairs.
 */
export const getEventGroupSummaryParts = (
  events: OpenHandsEvent[],
  lookupSource: OpenHandsEvent[] = events,
  actionById: ReadonlyMap<string, ActionEvent> = buildActionById(lookupSource),
): { key: string; count: number }[] => {
  const counts = new Map<StepKind, number>();
  events.forEach((event) => {
    const action = isObservationEvent(event)
      ? actionById.get(event.action_id ?? "")
      : event;
    if (action && isActionEvent(action) && action.action.kind === "ThinkAction") {
      return;
    }
    const kind = getStepKind(event, actionById);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  });
  return Array.from(counts, ([kind, count]) => ({
    key: STEP_KIND_KEYS[kind],
    count,
  }));
};

export function translateEventGroupSummaryPart(
  part: { key: string; count: number },
  lang: Language = "zh-CN",
): string {
  const isEn = lang === "en-US";
  const c = part.count;
  switch (part.key) {
    case STEP_KIND_KEYS.command:
      return isEn
        ? c === 1
          ? "Ran 1 command"
          : `Ran ${c} commands`
        : `执行了 ${c} 条命令`;
    case STEP_KIND_KEYS.read:
      return isEn
        ? c === 1
          ? "Read 1 file"
          : `Read ${c} files`
        : `读取了 ${c} 个文件`;
    case STEP_KIND_KEYS.edit:
      return isEn
        ? c === 1
          ? "Made 1 edit"
          : `Made ${c} edits`
        : `修改了 ${c} 处文件`;
    case STEP_KIND_KEYS.search:
      return isEn
        ? c === 1
          ? "Ran 1 search"
          : `Ran ${c} searches`
        : `执行了 ${c} 次搜索`;
    case STEP_KIND_KEYS.hook:
      return isEn
        ? c === 1
          ? "Ran 1 hook"
          : `Ran ${c} hooks`
        : `触发了 ${c} 个钩子`;
    case STEP_KIND_KEYS.tool:
    default:
      return isEn
        ? c === 1
          ? "Used 1 tool"
          : `Used ${c} tools`
        : `调用了 ${c} 次工具`;
  }
}

export function formatEventGroupSummary(
  events: OpenHandsEvent[],
  lookupSource: OpenHandsEvent[] = events,
  actionById: ReadonlyMap<string, ActionEvent> = buildActionById(lookupSource),
  lang: Language = "zh-CN",
): string {
  const parts = getEventGroupSummaryParts(events, lookupSource, actionById);
  if (parts.length === 0) {
    return lang === "en-US" ? "Thinking" : "思考过程";
  }
  const translated = parts.map((p) => translateEventGroupSummaryPart(p, lang));
  return lang === "en-US" ? translated.join(", ") : translated.join("、");
}

export const getSingleToolEvent = (events: OpenHandsEvent[]) => {
  const steps = events.filter(
    (event) =>
      !(
        (isActionEvent(event) && event.action.kind === "ThinkAction") ||
        (isObservationEvent(event) &&
          event.observation.kind === "ThinkObservation")
      ),
  );
  if (steps.length !== 1) return undefined;
  const event = steps[0];
  return isActionEvent(event) ||
    isObservationEvent(event) ||
    isUserRejectObservation(event) ||
    isACPToolCallEvent(event)
    ? event
    : undefined;
};
