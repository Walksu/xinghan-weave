import type { Member, WeaveMessage } from "../../../types/weave";
import {
  type Action,
  type ActionEvent,
  type AgentErrorEvent,
  type BaseEvent,
  type ExecuteBashAction,
  type ExecuteBashObservation,
  type FileEditorAction,
  type FileEditorObservation,
  type FinishAction,
  type GlobAction,
  type GlobObservation,
  type GrepAction,
  type GrepObservation,
  type ImageContent,
  type MessageEvent,
  type Observation,
  type ObservationEvent,
  type OpenHandsEvent,
  SecurityRisk,
  type StrReplaceEditorAction,
  type StrReplaceEditorObservation,
  type TaskItem,
  type TaskTrackerAction,
  type TaskTrackerObservation,
  type TerminalAction,
  type TerminalObservation,
  type TextContent,
  type ThinkAction,
  type ThinkingBlock,
  type UserRejectObservation,
  type WeaveApprovalEvent,
  type WeaveDiffEvent,
  type WeaveSystemEvent,
} from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isMessageEvent,
  isObservationEvent,
  isUserRejectObservation,
  isWeaveApprovalEvent,
  isWeaveDiffEvent,
} from "../types/typeGuards";
import type { AttachmentPayload } from "../utils/fileValidation";

export interface MemberAttribution {
  senderId?: string | null;
  senderName: string;
  senderMember?: Member;
  attachments?: AttachmentPayload[];
}

export interface MessageConversionResult {
  allEvents: OpenHandsEvent[];
  uiEvents: OpenHandsEvent[];
  attributionByEventId: Map<string, MemberAttribution>;
  messageByEventId: Map<string, WeaveMessage>;
}

const SYNTHETIC_TOOL_CALL_PREFIX = "weave-tc-";

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function asOptionalString(val: unknown): string | undefined {
  return typeof val === "string" && val.length > 0 ? val : undefined;
}

function asNumber(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function asBoolean(val: unknown): boolean {
  return Boolean(val);
}

function asRecord(val: unknown): Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function canonicalToolFamily(rawName: string): string {
  const norm = rawName.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (
    norm === "executebash" ||
    norm === "executebashaction" ||
    norm === "executebashobservation" ||
    norm === "executebashtool" ||
    norm === "terminal" ||
    norm === "terminalaction" ||
    norm === "terminalobservation" ||
    norm === "terminaltool" ||
    norm === "bash" ||
    norm === "cmd"
  ) {
    return "bash";
  }
  if (
    norm === "fileeditor" ||
    norm === "fileeditoraction" ||
    norm === "fileeditorobservation" ||
    norm === "fileeditortool" ||
    norm === "strreplaceeditor" ||
    norm === "strreplaceeditoraction" ||
    norm === "strreplaceeditorobservation" ||
    norm === "strreplaceeditortool"
  ) {
    return "file_editor";
  }
  if (norm === "grep" || norm === "grepaction" || norm === "grepobservation" || norm === "greptool") {
    return "grep";
  }
  if (norm === "glob" || norm === "globaction" || norm === "globobservation" || norm === "globtool") {
    return "glob";
  }
  if (
    norm === "tasktracker" ||
    norm === "tasktrackeraction" ||
    norm === "tasktrackerobservation" ||
    norm === "tasktrackertool"
  ) {
    return "task_tracker";
  }
  if (norm === "think" || norm === "thinkaction" || norm === "thinkobservation" || norm === "thinktool") {
    return "think";
  }
  if (norm === "finish" || norm === "finishaction" || norm === "finishobservation" || norm === "finishtool") {
    return "finish";
  }
  if (
    norm === "invokeskill" ||
    norm === "invokeskillaction" ||
    norm === "invokeskillobservation" ||
    norm === "skill"
  ) {
    return "invoke_skill";
  }
  if (norm === "task" || norm === "taskaction" || norm === "taskobservation" || norm === "delegate") {
    return "task";
  }
  if (norm === "browser" || norm === "browsertool" || norm === "browserobservation") {
    return "browser";
  }
  return norm;
}

function parseSecurityRisk(raw: unknown): SecurityRisk {
  const str = asString(raw).toUpperCase();
  if (str === "LOW") return SecurityRisk.LOW;
  if (str === "MEDIUM") return SecurityRisk.MEDIUM;
  if (str === "HIGH") return SecurityRisk.HIGH;
  return SecurityRisk.UNKNOWN;
}

function parseThinkingBlocks(raw: unknown): ThinkingBlock[] {
  if (!Array.isArray(raw)) return [];
  const blocks: ThinkingBlock[] = [];
  for (const item of raw) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      if (rec.type === "thinking" && typeof rec.thinking === "string") {
        blocks.push({
          type: "thinking",
          thinking: rec.thinking,
          signature: asString(rec.signature),
        });
      }
    }
  }
  return blocks;
}

function parseViewRange(raw: unknown): [number, number] | null {
  if (
    Array.isArray(raw) &&
    raw.length === 2 &&
    typeof raw[0] === "number" &&
    typeof raw[1] === "number"
  ) {
    return [raw[0], raw[1]];
  }
  return null;
}

function parseTaskList(raw: unknown): TaskItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const status = asString(item.status, "todo");
      const normalizedStatus: TaskItem["status"] =
        status === "done" || status === "in_progress" ? status : "todo";
      return {
        title: asString(item.title),
        notes: asString(item.notes),
        status: normalizedStatus,
      };
    });
}

function parseAttachments(raw: unknown): AttachmentPayload[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const items: AttachmentPayload[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const name = asString(rec.name);
    if (!name) continue;
    items.push({
      name,
      type: asString(rec.type, "application/octet-stream"),
      size: typeof rec.size === "number" ? rec.size : 0,
      isImage: Boolean(rec.isImage),
      uploadAsFile: typeof rec.uploadAsFile === "boolean" ? rec.uploadAsFile : undefined,
      dataUrl: asOptionalString(rec.dataUrl),
      textSnippet: asOptionalString(rec.textSnippet),
    });
  }
  return items.length > 0 ? items : undefined;
}

function resolveEventId(msg: WeaveMessage): string {
  const meta = asRecord(msg.metadata);
  return (
    asOptionalString(meta.eventId) ||
    asOptionalString(msg.sourceEventId) ||
    msg.id
  );
}

function resolveTimestamp(msg: WeaveMessage): string {
  const meta = asRecord(msg.metadata);
  return (
    asOptionalString(meta.timestamp) ||
    msg.createdAtIso ||
    msg.time ||
    new Date(0).toISOString()
  );
}

function resolveEditorCommand(
  rawCmd: unknown,
  meta: Record<string, unknown>,
  fallback: "view" | "create" | "str_replace" | "insert" | "undo_edit" = "view",
): "view" | "create" | "str_replace" | "insert" | "undo_edit" {
  const cmd = asString(rawCmd);
  if (
    cmd === "view" ||
    cmd === "create" ||
    cmd === "str_replace" ||
    cmd === "insert" ||
    cmd === "undo_edit"
  ) {
    return cmd;
  }
  if (meta.oldStr !== undefined || meta.newStr !== undefined || meta.oldContent !== undefined || meta.newContent !== undefined) {
    return "str_replace";
  }
  if (meta.fileText !== undefined) {
    return "create";
  }
  return fallback;
}

function buildActionFromMessage(
  msg: WeaveMessage,
  eventId: string,
  timestamp: string,
): ActionEvent {
  const meta = asRecord(msg.metadata);
  const toolName = asString(meta.tool) || msg.senderName || "tool";
  const family = canonicalToolFamily(asString(meta.actionKind) || toolName);
  const toolCallId =
    asOptionalString(meta.toolCallId) || `${SYNTHETIC_TOOL_CALL_PREFIX}${eventId}`;
  const thoughtText = asString(meta.thought);
  const reasoningContent = asOptionalString(meta.reasoningContent) ?? null;
  const thinkingBlocks = parseThinkingBlocks(meta.thinkingBlocks);
  const securityRisk = parseSecurityRisk(meta.securityRisk);
  const summary = asOptionalString(meta.summary) ?? null;

  let action: Action;
  const explicitKind = asOptionalString(meta.actionKind);

  if (family === "think" || meta.kind === "think") {
    action = {
      kind: "ThinkAction",
      thought: thoughtText || msg.content || "",
    } satisfies ThinkAction;
  } else if (family === "finish" || meta.kind === "finish") {
    action = {
      kind: "FinishAction",
      message: asString(meta.message) || msg.content || thoughtText,
    } satisfies FinishAction;
  } else if (family === "bash") {
    const kind =
      explicitKind === "TerminalAction" ? "TerminalAction" : "ExecuteBashAction";
    const command = asString(meta.command) || msg.content || "";
    action = {
      kind,
      command,
      is_input: asBoolean(meta.isInput),
      timeout: asNumber(meta.timeout),
      reset: asBoolean(meta.reset),
    } satisfies ExecuteBashAction | TerminalAction;
  } else if (family === "file_editor") {
    const kind =
      explicitKind === "StrReplaceEditorAction"
        ? "StrReplaceEditorAction"
        : "FileEditorAction";
    action = {
      kind,
      command: resolveEditorCommand(meta.command, meta, "view"),
      path: asString(meta.path) || msg.content || "",
      file_text: asOptionalString(meta.fileText) ?? null,
      old_str: asOptionalString(meta.oldStr) ?? null,
      new_str: asOptionalString(meta.newStr) ?? null,
      insert_line: asNumber(meta.insertLine),
      view_range: parseViewRange(meta.viewRange),
    } satisfies FileEditorAction | StrReplaceEditorAction;
  } else if (family === "grep") {
    action = {
      kind: "GrepAction",
      pattern: asString(meta.pattern) || msg.content || "",
      path: asOptionalString(meta.searchPath) ?? asOptionalString(meta.path) ?? null,
      include: asOptionalString(meta.includePattern) ?? null,
    } satisfies GrepAction;
  } else if (family === "glob") {
    action = {
      kind: "GlobAction",
      pattern: asString(meta.pattern) || msg.content || "",
      path: asOptionalString(meta.searchPath) ?? asOptionalString(meta.path) ?? null,
    } satisfies GlobAction;
  } else if (family === "task_tracker") {
    const rawCmd = asString(meta.command);
    action = {
      kind: "TaskTrackerAction",
      command: rawCmd === "plan" ? "plan" : "view",
      task_list: parseTaskList(meta.taskList),
    } satisfies TaskTrackerAction;
  } else if (family === "invoke_skill") {
    action = {
      kind: "InvokeSkillAction",
      name: asString(meta.skillName) || asString(meta.name) || toolName,
    };
  } else if (family === "task") {
    action = {
      kind: "TaskAction",
      prompt: asString(meta.prompt) || msg.content || "",
      subagent_type: asString(meta.subagentType) || asString(meta.subagent) || "subagent",
      description: asOptionalString(meta.description) ?? null,
    };
  } else {
    action = {
      kind: "MCPToolAction",
      data: asRecord(meta.arguments ?? meta.data ?? meta),
    };
  }

  return {
    id: eventId,
    timestamp,
    source: "agent",
    thought:
      family === "think"
        ? []
        : thoughtText
          ? [{ type: "text", text: thoughtText }]
          : [],
    reasoning_content: reasoningContent,
    thinking_blocks: thinkingBlocks,
    action,
    tool_name: toolName,
    tool_call_id: toolCallId,
    tool_call: {
      id: toolCallId,
      type: "function",
      function: {
        name: toolName,
        arguments: JSON.stringify(action),
      },
    },
    llm_response_id: asOptionalString(meta.llmResponseId) || eventId,
    security_risk: securityRisk,
    summary,
  };
}

function buildObservationFromMessage(
  msg: WeaveMessage,
  eventId: string,
  timestamp: string,
): ObservationEvent {
  const meta = asRecord(msg.metadata);
  const toolName = asString(meta.tool) || msg.senderName || "tool";
  const family = canonicalToolFamily(asString(meta.observationKind) || toolName);
  const toolCallId =
    asOptionalString(meta.toolCallId) || `${SYNTHETIC_TOOL_CALL_PREFIX}${eventId}`;
  const actionId = asString(meta.actionId);
  const rawOutput = asOptionalString(meta.output) ?? msg.content ?? "";
  const isError = Boolean(meta.isError) || meta.status === "error";
  const exitCode = asNumber(meta.exitCode);
  const explicitKind = asOptionalString(meta.observationKind);

  let observation: Observation;

  if (family === "think") {
    observation = {
      kind: "ThinkObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
    };
  } else if (family === "finish") {
    observation = {
      kind: "FinishObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
    };
  } else if (family === "bash") {
    const command = asOptionalString(meta.command) ?? null;
    const timeout = asBoolean(meta.timeout);
    if (explicitKind === "TerminalObservation") {
      observation = {
        kind: "TerminalObservation",
        content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
        command,
        exit_code: exitCode,
        is_error: isError,
        timeout,
        metadata: {
          exit_code: exitCode ?? (isError ? 1 : 0),
          pid: 0,
          username: null,
          hostname: null,
          working_dir: null,
          py_interpreter_path: null,
          prefix: "",
          suffix: "",
        },
      } satisfies TerminalObservation;
    } else {
      observation = {
        kind: "ExecuteBashObservation",
        content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
        command,
        exit_code: exitCode,
        error: isError,
        timeout,
        metadata: {
          exit_code: exitCode ?? (isError ? 1 : 0),
          pid: 0,
          username: null,
          hostname: null,
          working_dir: null,
          py_interpreter_path: null,
          prefix: "",
          suffix: "",
        },
      } satisfies ExecuteBashObservation;
    }
  } else if (family === "file_editor") {
    const kind =
      explicitKind === "StrReplaceEditorObservation"
        ? "StrReplaceEditorObservation"
        : "FileEditorObservation";
    const errText = asOptionalString(meta.error) ?? (isError ? rawOutput : null);
    observation = {
      kind,
      content: rawOutput ? [{ type: "text", text: rawOutput }] : undefined,
      command: resolveEditorCommand(meta.command, meta, "str_replace"),
      output: rawOutput,
      path: asOptionalString(meta.path) ?? null,
      prev_exist: meta.prevExist !== undefined ? Boolean(meta.prevExist) : true,
      old_content: asOptionalString(meta.oldContent) ?? null,
      new_content: asOptionalString(meta.newContent) ?? null,
      error: errText,
    } satisfies FileEditorObservation | StrReplaceEditorObservation;
  } else if (family === "grep") {
    const matches = Array.isArray(meta.matches)
      ? meta.matches.filter((m): m is string => typeof m === "string")
      : [];
    observation = {
      kind: "GrepObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
      matches,
      pattern: asString(meta.pattern),
      search_path: asString(meta.searchPath) || asString(meta.path),
      include_pattern: asOptionalString(meta.includePattern) ?? null,
      truncated: Boolean(meta.truncated),
    } satisfies GrepObservation;
  } else if (family === "glob") {
    const files = Array.isArray(meta.files)
      ? meta.files.filter((m): m is string => typeof m === "string")
      : [];
    observation = {
      kind: "GlobObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
      files,
      pattern: asString(meta.pattern),
      search_path: asString(meta.searchPath) || asString(meta.path),
      truncated: Boolean(meta.truncated),
    } satisfies GlobObservation;
  } else if (family === "task_tracker") {
    observation = {
      kind: "TaskTrackerObservation",
      content: rawOutput,
      command: asString(meta.command, "plan"),
      task_list: parseTaskList(meta.taskList),
    } satisfies TaskTrackerObservation;
  } else if (family === "invoke_skill") {
    observation = {
      kind: "InvokeSkillObservation",
      skill_name: asString(meta.skillName) || toolName,
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
    };
  } else if (family === "task") {
    observation = {
      kind: "TaskObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
      task_id: asString(meta.taskId) || msg.taskId,
      subagent: asString(meta.subagent) || asString(meta.subagentType),
      status: asString(meta.status, isError ? "failed" : "completed"),
    };
  } else {
    observation = {
      kind: "MCPToolObservation",
      content: rawOutput ? [{ type: "text", text: rawOutput }] : [],
      is_error: isError,
      tool_name: toolName,
    };
  }

  return {
    id: eventId,
    timestamp,
    source: "environment",
    tool_name: toolName,
    tool_call_id: toolCallId,
    action_id: actionId,
    observation,
  };
}

/**
 * Find the matching ActionEvent index in `uiEvents` for an incoming
 * ObservationEvent or UserRejectObservation.
 *
 * 1. Exact `action_id === uiEvent.id`.
 * 2. Fallback for legacy messages lacking `actionId`:
 *    - match `tool_call_id` (when non-synthetic)
 *    - else match the most recent unpaired `ActionEvent` with the same
 *      canonical tool family before any message/approval/diff boundary.
 */
function findPairedActionIndex(
  event: ObservationEvent | UserRejectObservation,
  uiEvents: OpenHandsEvent[],
): number {
  if (event.action_id) {
    const exactIdx = uiEvents.findIndex(
      (uiEvent) => isActionEvent(uiEvent) && uiEvent.id === event.action_id,
    );
    if (exactIdx !== -1) return exactIdx;
  }

  if (
    event.tool_call_id &&
    !event.tool_call_id.startsWith(SYNTHETIC_TOOL_CALL_PREFIX)
  ) {
    const tcIdx = uiEvents.findIndex(
      (uiEvent) =>
        isActionEvent(uiEvent) &&
        uiEvent.tool_call_id === event.tool_call_id,
    );
    if (tcIdx !== -1) return tcIdx;
  }

  const targetFamily = canonicalToolFamily(
    isObservationEvent(event)
      ? event.tool_name || event.observation.kind
      : event.tool_name,
  );

  for (let i = uiEvents.length - 1; i >= 0; i -= 1) {
    const candidate = uiEvents[i];
    if (
      isMessageEvent(candidate) ||
      isWeaveApprovalEvent(candidate) ||
      isWeaveDiffEvent(candidate)
    ) {
      break;
    }
    if (!isActionEvent(candidate)) continue;
    const candidateFamily = canonicalToolFamily(
      candidate.tool_name || candidate.action.kind,
    );
    if (candidateFamily === targetFamily) {
      return i;
    }
  }

  return -1;
}

function enrichObservationFromAction(
  obsEvent: ObservationEvent | UserRejectObservation,
  actionEvent: ActionEvent,
): void {
  if (!obsEvent.action_id) {
    obsEvent.action_id = actionEvent.id;
  }
  if (
    (!obsEvent.tool_call_id ||
      obsEvent.tool_call_id.startsWith(SYNTHETIC_TOOL_CALL_PREFIX)) &&
    actionEvent.tool_call_id
  ) {
    obsEvent.tool_call_id = actionEvent.tool_call_id;
  }

  if (!isObservationEvent(obsEvent)) return;

  const { observation } = obsEvent;
  const { action } = actionEvent;

  if (
    (observation.kind === "ExecuteBashObservation" ||
      observation.kind === "TerminalObservation") &&
    (action.kind === "ExecuteBashAction" || action.kind === "TerminalAction")
  ) {
    if (!observation.command && action.command) {
      observation.command = action.command;
    }
  }

  if (
    (observation.kind === "FileEditorObservation" ||
      observation.kind === "StrReplaceEditorObservation") &&
    (action.kind === "FileEditorAction" ||
      action.kind === "StrReplaceEditorAction")
  ) {
    if (!observation.path && action.path) {
      observation.path = action.path;
    }
    if (action.command) {
      observation.command = action.command;
    }
  }

  if (
    (observation.kind === "GrepObservation" ||
      observation.kind === "GlobObservation") &&
    (action.kind === "GrepAction" || action.kind === "GlobAction")
  ) {
    if (!observation.pattern && action.pattern) {
      observation.pattern = action.pattern;
    }
    if (!observation.search_path && action.path) {
      observation.search_path = action.path;
    }
  }
}

export const handleEventForUI = (
  event: OpenHandsEvent,
  uiEvents: OpenHandsEvent[],
): OpenHandsEvent[] => {
  const newUiEvents = [...uiEvents];

  if (isACPToolCallEvent(event)) {
    const existingIndex = newUiEvents.findIndex(
      (uiEvent) =>
        isACPToolCallEvent(uiEvent) &&
        uiEvent.tool_call_id === event.tool_call_id,
    );
    if (existingIndex !== -1) {
      newUiEvents[existingIndex] = event;
    } else {
      newUiEvents.push(event);
    }
    return newUiEvents;
  }

  if (isObservationEvent(event)) {
    if (event.observation.kind === "ThinkObservation") {
      return newUiEvents;
    }
    if (event.observation.kind === "FinishObservation") {
      return newUiEvents;
    }
  }

  if (isObservationEvent(event) || isUserRejectObservation(event)) {
    const actionIndex = findPairedActionIndex(event, newUiEvents);
    if (actionIndex !== -1) {
      const matchedAction = newUiEvents[actionIndex] as ActionEvent;
      if (
        isUserRejectObservation(event) &&
        (matchedAction.action.kind === "ThinkAction" ||
          matchedAction.action.kind === "FinishAction")
      ) {
        return newUiEvents;
      }
      enrichObservationFromAction(event, matchedAction);
      newUiEvents[actionIndex] = event;
    } else {
      newUiEvents.push(event);
    }
    return newUiEvents;
  }

  newUiEvents.push(event);
  return newUiEvents;
};

function convertWeaveMessageToEvent(msg: WeaveMessage): OpenHandsEvent {
  const meta = asRecord(msg.metadata);
  const eventId = resolveEventId(msg);
  const timestamp = resolveTimestamp(msg);
  const kind = asString(meta.kind);

  // 1. WEAVE Approval & Diff cards (interleaved inline)
  if (msg.role === "approval" || kind === "approval") {
    return {
      id: eventId,
      timestamp,
      source: "system",
      kind: "WeaveApprovalEvent",
      message: msg,
    } satisfies WeaveApprovalEvent;
  }

  if (msg.role === "diff" || kind === "code_patch") {
    return {
      id: eventId,
      timestamp,
      source: "system",
      kind: "WeaveDiffEvent",
      message: msg,
    } satisfies WeaveDiffEvent;
  }

  // 2. User messages (with optional image/file attachments)
  if (msg.role === "user") {
    const attachments = parseAttachments(meta.attachments);
    const contentBlocks: (TextContent | ImageContent)[] = [];
    if (msg.content) {
      contentBlocks.push({ type: "text", text: msg.content });
    }
    const imageUrls = (attachments ?? [])
      .filter((a) => a.isImage && !a.uploadAsFile && a.dataUrl)
      .map((a) => a.dataUrl as string);
    if (imageUrls.length > 0) {
      contentBlocks.push({ type: "image", image_urls: imageUrls });
    }

    return {
      id: eventId,
      timestamp,
      source: "user",
      sender: msg.senderName,
      llm_message: {
        role: "user",
        content: contentBlocks,
      },
      activated_skills: Array.isArray(meta.activatedSkills)
        ? meta.activatedSkills.filter((s): s is string => typeof s === "string")
        : [],
      extended_content: [],
    } satisfies MessageEvent;
  }

  // 3. Assistant messages (MessageEvent or FinishAction)
  if (msg.role === "assistant") {
    if (kind === "finish" || meta.actionKind === "FinishAction") {
      return buildActionFromMessage(
        {
          ...msg,
          metadata: {
            ...meta,
            kind: "finish",
            actionKind: "FinishAction",
            tool: asString(meta.tool, "finish"),
          },
        },
        eventId,
        timestamp,
      );
    }

    return {
      id: eventId,
      timestamp,
      source: "agent",
      sender: msg.senderName || "OpenHands Agent",
      llm_message: {
        role: "assistant",
        content: msg.content ? [{ type: "text", text: msg.content }] : [],
        reasoning_content: asOptionalString(meta.reasoningContent) ?? null,
        thinking_blocks: parseThinkingBlocks(meta.thinkingBlocks),
      },
      activated_skills: [],
      extended_content: [],
    } satisfies MessageEvent;
  }

  // 4. System / Error messages
  if (msg.role === "system") {
    const eventKind = asString(meta.eventKind);
    if (eventKind === "AgentErrorEvent") {
      return {
        id: eventId,
        timestamp,
        source: "agent",
        kind: "AgentErrorEvent",
        tool_name:
          asOptionalString(meta.tool) ||
          asOptionalString(meta.code) ||
          (msg.senderName && msg.senderName !== "AgentErrorEvent"
            ? msg.senderName
            : "") ||
          "agent",
        tool_call_id:
          asOptionalString(meta.toolCallId) ||
          `${SYNTHETIC_TOOL_CALL_PREFIX}${eventId}`,
        error: msg.content,
      } satisfies AgentErrorEvent;
    }

    const levelRaw = asString(meta.level);
    const level: "info" | "warning" | "error" =
      levelRaw === "error" || kind === "error"
        ? "error"
        : levelRaw === "warning"
          ? "warning"
          : "info";

    return {
      id: eventId,
      timestamp,
      source: "system",
      kind: "WeaveSystemEvent",
      level,
      senderName: msg.senderName || "WEAVE System",
      content: msg.content,
      code: asOptionalString(meta.code),
      detail: asOptionalString(meta.detail),
      message: msg,
    } satisfies WeaveSystemEvent;
  }

  // 5. Tool messages (think, user_reject, tool_action, tool_observation, or legacy)
  if (msg.role === "tool") {
    if (kind === "user_reject" || meta.eventKind === "UserRejectObservation") {
      const toolName = asString(meta.tool) || msg.senderName || "tool";
      return {
        id: eventId,
        timestamp,
        source: "environment",
        tool_name: toolName,
        tool_call_id:
          asOptionalString(meta.toolCallId) ||
          `${SYNTHETIC_TOOL_CALL_PREFIX}${eventId}`,
        action_id: asString(meta.actionId),
        rejection_reason: asString(meta.rejectionReason) || msg.content,
      } satisfies UserRejectObservation;
    }

    if (kind === "think" || meta.actionKind === "ThinkAction") {
      return buildActionFromMessage(
        {
          ...msg,
          metadata: {
            ...meta,
            kind: "think",
            actionKind: "ThinkAction",
            tool: asString(meta.tool, "think"),
          },
        },
        eventId,
        timestamp,
      );
    }

    const isObservation =
      kind === "tool_observation" ||
      meta.eventKind === "ObservationEvent" ||
      Boolean(meta.observationKind) ||
      (kind !== "tool_action" &&
        (meta.output !== undefined ||
          meta.exitCode !== undefined ||
          meta.isError !== undefined ||
          meta.status === "ok" ||
          meta.status === "error"));

    if (isObservation) {
      return buildObservationFromMessage(msg, eventId, timestamp);
    }

    return buildActionFromMessage(msg, eventId, timestamp);
  }

  // Fallback for any unexpected role
  return {
    id: eventId,
    timestamp,
    source: "system",
    kind: "WeaveSystemEvent",
    level: "info",
    senderName: msg.senderName || "WEAVE",
    content: msg.content,
    message: msg,
  } satisfies BaseEvent & WeaveSystemEvent;
}

/**
 * Pure converter: transforms persisted `WeaveMessage[]` into OpenHands + WEAVE events.
 * NEVER synthesizes events from `task.phases`.
 */
export function weaveMessagesToOpenHandsEvents(
  messages: WeaveMessage[],
  members: Member[],
): MessageConversionResult {
  const memberById = new Map<string, Member>();
  const memberByName = new Map<string, Member>();
  for (const member of members) {
    memberById.set(member.id, member);
    if (member.name) {
      memberByName.set(member.name, member);
    }
  }

  const allEvents: OpenHandsEvent[] = [];
  let uiEvents: OpenHandsEvent[] = [];
  const seenIds = new Set<string>();
  const attributionByEventId = new Map<string, MemberAttribution>();
  const messageByEventId = new Map<string, WeaveMessage>();

  for (const msg of messages) {
    const event = convertWeaveMessageToEvent(msg);
    if (seenIds.has(event.id)) {
      continue;
    }
    seenIds.add(event.id);

    const meta = asRecord(msg.metadata);
    const attachments = parseAttachments(meta.attachments);
    const senderMember = msg.senderId
      ? memberById.get(msg.senderId)
      : msg.role === "user" && msg.senderName
        ? memberByName.get(msg.senderName)
        : undefined;

    attributionByEventId.set(event.id, {
      senderId: msg.senderId,
      senderName: msg.senderName || senderMember?.name || "",
      senderMember,
      attachments,
    });
    messageByEventId.set(event.id, msg);

    allEvents.push(event);
    uiEvents = handleEventForUI(event, uiEvents);
  }

  return {
    allEvents,
    uiEvents,
    attributionByEventId,
    messageByEventId,
  };
}
