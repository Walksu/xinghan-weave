import React from "react";
import type { Language } from "../../../services/i18n";
import {
  type ACPToolCallEvent,
  type ActionEvent,
  type BrowserClickAction,
  type BrowserGetContentAction,
  type BrowserGetStateAction,
  type BrowserGoBackAction,
  type BrowserListTabsAction,
  type BrowserNavigateAction,
  type BrowserObservation,
  type BrowserScrollAction,
  type BrowserSwitchTabAction,
  type BrowserCloseTabAction,
  type BrowserTypeAction,
  type ClassifyAndSwitchLLMObservation,
  type ExecuteBashAction,
  type ExecuteBashObservation,
  type FileEditorAction,
  type FileEditorObservation,
  type FinishAction,
  type FinishObservation,
  type GlobAction,
  type GlobObservation,
  type GrepAction,
  type GrepObservation,
  type InvokeSkillAction,
  type InvokeSkillObservation,
  type MCPToolAction,
  type MCPToolObservation,
  type ObservationEvent,
  type OpenHandsEvent,
  SecurityRisk,
  type SkillReadyEvent,
  type StrReplaceEditorAction,
  type StrReplaceEditorObservation,
  type SwitchLLMObservation,
  type TaskTrackerAction,
  type TaskTrackerObservation,
  type TerminalAction,
  type TerminalObservation,
  type ThinkAction,
  type ThinkObservation,
} from "../types/ohEvents";
import {
  isACPToolCallEvent,
  isActionEvent,
  isObservationEvent,
  isSkillReadyEvent,
  isUserRejectObservation,
  isWeaveApprovalEvent,
  isWeaveDiffEvent,
  isWeaveSystemEvent,
} from "../types/typeGuards";

export {
  canAnchorAfterEvent,
  createSkillReadyEvent,
  getSkillReadyContent,
  getSkillReadyItems,
  hasUserEvent,
  isCorrectiveNudge,
  isMarkdownFileEditorEvent,
  isMessageEditResult,
  isReactionResult,
  parseMessageFromEvent,
  shouldRenderEvent,
  shouldShowSkillReadyEvent,
} from "./groupEvents";

export const MAX_CONTENT_LENGTH = 1000;

export type ObservationResultStatus = "success" | "error" | "timeout";

export const getDefaultEventContent = (event: OpenHandsEvent): string =>
  `\`\`\`json\n${JSON.stringify(event, null, 2)}\n\`\`\``;

const longestBacktickRun = (content: string): number =>
  Math.max(
    0,
    ...Array.from(content.matchAll(/`+/g), (match) => match[0].length),
  );

export const markdownFence = (content: string, language = ""): string => {
  const fence = "`".repeat(Math.max(3, longestBacktickRun(content) + 1));
  return `${fence}${language}\n${content}\n${fence}`;
};

export const markdownInlineCode = (content: string): string => {
  const ticks = "`".repeat(longestBacktickRun(content) + 1);
  const padded = /^`|`$/.test(content) ? ` ${content} ` : content;
  return `${ticks}${padded}${ticks}`;
};

export const trimEventTitleText = (text: string, maxLength: number): string => {
  if (!text) return "";
  return text.length > maxLength ? `${text.substring(0, maxLength)}...` : text;
};

// =============================================================================
// Observation Result Status
// =============================================================================

export const getACPToolCallResult = (
  event: ACPToolCallEvent,
): ObservationResultStatus | undefined => {
  if (event.is_error || event.status === "failed") return "error";
  if (event.status === "completed") return "success";
  return undefined;
};

export const getObservationResult = (
  event: ObservationEvent,
): ObservationResultStatus => {
  const { observation } = event;
  const observationType = observation.kind;

  switch (observationType) {
    case "ExecuteBashObservation": {
      const obs = observation as ExecuteBashObservation;
      const exitCode = obs.exit_code;
      const metaExit = obs.metadata?.exit_code;
      if (exitCode === -1 || metaExit === -1) return "timeout";
      if (obs.timeout) return "timeout";
      if (exitCode === 0 || metaExit === 0) return "success";
      if (obs.error === false && exitCode === null && metaExit === undefined) {
        return "success";
      }
      return "error";
    }
    case "TerminalObservation": {
      const obs = observation as TerminalObservation;
      const exitCode = obs.exit_code ?? obs.metadata?.exit_code ?? null;
      if (obs.timeout || exitCode === -1) return "timeout";
      if (exitCode === 0) return "success";
      if (obs.is_error) return "error";
      return "success";
    }
    case "FileEditorObservation":
    case "StrReplaceEditorObservation": {
      const obs = observation as
        | FileEditorObservation
        | StrReplaceEditorObservation;
      if (obs.error) return "error";
      return "success";
    }
    case "MCPToolObservation":
      return (observation as MCPToolObservation).is_error ? "error" : "success";
    case "SwitchLLMObservation":
      return (observation as SwitchLLMObservation).is_error
        ? "error"
        : "success";
    case "ClassifyAndSwitchLLMObservation":
      return (observation as ClassifyAndSwitchLLMObservation).is_error
        ? "error"
        : "success";
    case "InvokeSkillObservation":
      return (observation as InvokeSkillObservation).is_error
        ? "error"
        : "success";
    case "TaskObservation": {
      const obs = observation as { is_error?: boolean; status?: string };
      return obs.is_error || obs.status === "failed" ? "error" : "success";
    }
    default: {
      const obs = observation as { is_error?: boolean; error?: string | null };
      if (obs.is_error || obs.error) return "error";
      return "success";
    }
  }
};

// =============================================================================
// Action Content
// =============================================================================

const getRiskText = (risk: SecurityRisk, lang: Language = "zh-CN") => {
  const isEn = lang === "en-US";
  switch (risk) {
    case SecurityRisk.LOW:
      return isEn ? "Security risk: Low" : "安全风险：低";
    case SecurityRisk.MEDIUM:
      return isEn ? "Security risk: Medium" : "安全风险：中";
    case SecurityRisk.HIGH:
      return isEn ? "Security risk: High" : "安全风险：高";
    case SecurityRisk.UNKNOWN:
    default:
      return isEn ? "Security risk: Unknown" : "安全风险：未知";
  }
};

const getNoContentActionContent = (): string => "";

const getInvokeSkillActionContent = (action: InvokeSkillAction): string =>
  action.name ? `**Skill:** \`${action.name}\`` : getNoContentActionContent();

const getSearchActionContent = (
  event: ActionEvent<GlobAction | GrepAction>,
): string => {
  const { action } = event;
  const parts: string[] = [];
  if (action.pattern) {
    parts.push(`**Pattern:** \`${action.pattern}\``);
  }
  if (action.path) {
    parts.push(`**Path:** \`${action.path}\``);
  }
  if ("include" in action && action.include) {
    parts.push(`**Include:** \`${action.include}\``);
  }
  return parts.length > 0 ? parts.join("\n") : getNoContentActionContent();
};

const getFileEditorActionContent = (
  action: FileEditorAction | StrReplaceEditorAction,
): string => {
  if (action.command !== "create" || !action.file_text) {
    return getNoContentActionContent();
  }
  let fileText = action.file_text;
  if (fileText.length > MAX_CONTENT_LENGTH) {
    fileText = `${fileText.slice(0, MAX_CONTENT_LENGTH)}...`;
  }
  return `${action.path}\n${fileText}`;
};

const getExecuteBashActionContent = (
  event: ActionEvent<ExecuteBashAction | TerminalAction>,
  lang: Language = "zh-CN",
): string => {
  let content = `Command:\n\`${event.action.command}\``;
  if (
    event.security_risk === SecurityRisk.HIGH ||
    event.security_risk === SecurityRisk.MEDIUM
  ) {
    content += `\n\n${getRiskText(event.security_risk, lang)}`;
  }
  return content;
};

const getMCPToolActionContent = (action: MCPToolAction): string => {
  let details = `**MCP Tool Call**\n\n`;
  details += `**Arguments:**\n\`\`\`json\n${JSON.stringify(action.data ?? {}, null, 2)}\n\`\`\``;
  return details;
};

const getThinkActionContent = (action: ThinkAction): string => action.thought;

const getFinishActionContent = (action: FinishAction): string =>
  action.message.trim();

const getTaskTrackerActionContent = (action: TaskTrackerAction): string => {
  let content = `**Command:** \`${action.command}\``;
  if (action.command === "plan") {
    if (action.task_list && action.task_list.length > 0) {
      content += `\n\n**Task List (${action.task_list.length} ${action.task_list.length === 1 ? "item" : "items"}):**\n`;
      action.task_list.forEach((task, index: number) => {
        const statusMap = {
          todo: "⏳",
          in_progress: "🔄",
          done: "✅",
        };
        const statusIcon =
          statusMap[task.status as keyof typeof statusMap] || "❓";
        content += `\n${index + 1}. ${statusIcon} **[${task.status.toUpperCase().replace("_", " ")}]** ${task.title}`;
        if (task.notes) {
          content += `\n   *Notes: ${task.notes}*`;
        }
      });
    } else {
      content += "\n\n**Task List:** Empty";
    }
  }
  return content;
};

type BrowserAction =
  | BrowserNavigateAction
  | BrowserClickAction
  | BrowserTypeAction
  | BrowserGetStateAction
  | BrowserGetContentAction
  | BrowserScrollAction
  | BrowserGoBackAction
  | BrowserListTabsAction
  | BrowserSwitchTabAction
  | BrowserCloseTabAction;

const getBrowserActionContent = (action: BrowserAction): string => {
  switch (action.kind) {
    case "BrowserNavigateAction": {
      let content = `Browsing ${action.url}`;
      if (action.new_tab) content += `\n**New Tab:** Yes`;
      return content;
    }
    case "BrowserClickAction": {
      let content = `**Element Index:** ${action.index}`;
      if (action.new_tab) content += `\n**New Tab:** Yes`;
      return content;
    }
    case "BrowserTypeAction": {
      const textPreview =
        action.text.length > 50
          ? `${action.text.slice(0, 50)}...`
          : action.text;
      return `**Element Index:** ${action.index}\n**Text:** ${textPreview}`;
    }
    case "BrowserGetStateAction":
      return action.include_screenshot ? `**Include Screenshot:** Yes` : "";
    case "BrowserGetContentAction": {
      const parts: string[] = [];
      if (action.extract_links) parts.push(`**Extract Links:** Yes`);
      if (action.start_from_char > 0) {
        parts.push(`**Start From Character:** ${action.start_from_char}`);
      }
      return parts.join("\n");
    }
    case "BrowserScrollAction":
      return `**Direction:** ${action.direction}`;
    case "BrowserSwitchTabAction":
    case "BrowserCloseTabAction":
      return `**Tab ID:** ${action.tab_id}`;
    default:
      return "";
  }
};

export const getActionContent = (
  event: ActionEvent,
  lang: Language = "zh-CN",
): string => {
  const { action } = event;
  switch (action.kind) {
    case "FileEditorAction":
    case "StrReplaceEditorAction":
      return getFileEditorActionContent(
        action as FileEditorAction | StrReplaceEditorAction,
      );
    case "ExecuteBashAction":
    case "TerminalAction":
      return getExecuteBashActionContent(
        event as ActionEvent<ExecuteBashAction | TerminalAction>,
        lang,
      );
    case "MCPToolAction":
      return getMCPToolActionContent(action as MCPToolAction);
    case "ThinkAction":
      return getThinkActionContent(action as ThinkAction);
    case "FinishAction":
      return getFinishActionContent(action as FinishAction);
    case "TaskTrackerAction":
      return getTaskTrackerActionContent(action as TaskTrackerAction);
    case "BrowserNavigateAction":
    case "BrowserClickAction":
    case "BrowserTypeAction":
    case "BrowserGetStateAction":
    case "BrowserGetContentAction":
    case "BrowserScrollAction":
    case "BrowserGoBackAction":
    case "BrowserListTabsAction":
    case "BrowserSwitchTabAction":
    case "BrowserCloseTabAction":
      return getBrowserActionContent(action as BrowserAction);
    case "GrepAction":
    case "GlobAction":
      return getSearchActionContent(
        event as ActionEvent<GlobAction | GrepAction>,
      );
    case "InvokeSkillAction":
      return getInvokeSkillActionContent(action as InvokeSkillAction);
    default:
      return getDefaultEventContent(event);
  }
};

// =============================================================================
// Observation Content
// =============================================================================

const getFileEditorObservationContent = (
  event: ObservationEvent<FileEditorObservation | StrReplaceEditorObservation>,
): string => {
  const { observation } = event;
  if (observation.error) {
    return `**Error:**\n${observation.error}`;
  }

  const textContent =
    "content" in observation && Array.isArray(observation.content)
      ? observation.content
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n")
      : null;

  const successMessage = getObservationResult(event) === "success";
  if (
    (successMessage &&
      "old_content" in observation &&
      "new_content" in observation &&
      observation.old_content &&
      observation.new_content) ||
    observation.command === "view"
  ) {
    const displayContent = textContent || observation.output;
    return displayContent ? `\`\`\`\n${displayContent}\n\`\`\`` : "";
  }

  return textContent || observation.output || "";
};

const getTerminalObservationContent = (
  event: ObservationEvent<ExecuteBashObservation | TerminalObservation>,
  lang: Language = "zh-CN",
): string => {
  const { observation } = event;
  const textContent = (observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  let content = textContent || "";
  if (content.length > MAX_CONTENT_LENGTH) {
    content = `${content.slice(0, MAX_CONTENT_LENGTH)}...`;
  }

  let output = "";
  if (observation.command) {
    output += `Command: \`${observation.command}\`\n\n`;
  }
  const noOutput = lang === "en-US" ? "(no output)" : "(无输出)";
  output += `Output:\n\`\`\`sh\n${content.trim() || noOutput}\n\`\`\``;
  return output;
};

const getBrowserObservationContent = (
  event: ObservationEvent<BrowserObservation>,
): string => {
  const { observation } = event;
  const textContent =
    "content" in observation && Array.isArray(observation.content)
      ? observation.content
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n")
      : observation.output || "";

  let contentDetails = "";
  if (observation.error) {
    contentDetails += `**Error:**\n${observation.error}`;
  } else if (textContent) {
    contentDetails += `**Output:**\n${textContent}`;
  } else {
    contentDetails += "Browser action completed successfully.";
  }

  if (contentDetails.length > MAX_CONTENT_LENGTH) {
    contentDetails = `${contentDetails.slice(0, MAX_CONTENT_LENGTH)}...(truncated)`;
  }
  return contentDetails;
};

const getMCPToolObservationContent = (
  event: ObservationEvent<MCPToolObservation>,
): string => {
  const { observation } = event;
  const textContent = (observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  let content = `**Tool:** ${observation.tool_name || event.tool_name}\n\n`;
  if (observation.is_error) {
    content += `**Error:**\n${textContent}`;
  } else {
    content += `**Result:**\n${textContent}`;
  }

  if (content.length > MAX_CONTENT_LENGTH) {
    content = `${content.slice(0, MAX_CONTENT_LENGTH)}...`;
  }
  return content;
};

const getInvokeSkillObservationContent = (
  event: ObservationEvent<InvokeSkillObservation>,
): string => {
  const { observation } = event;
  const textContent = (observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  const header = observation.skill_name
    ? `**Skill:** \`${observation.skill_name}\`\n\n`
    : "";
  const body = observation.is_error
    ? `**Error:**\n${textContent}`
    : textContent;

  let content = `${header}${body}`;
  if (content.length > MAX_CONTENT_LENGTH) {
    content = `${content.slice(0, MAX_CONTENT_LENGTH)}...(truncated)`;
  }
  return content;
};

const getTaskTrackerObservationContent = (
  event: ObservationEvent<TaskTrackerObservation>,
): string => {
  const { observation } = event;
  const { command, task_list: taskList } = observation;
  let content = `**Command:** \`${command}\``;

  if (command === "plan" && taskList && taskList.length > 0) {
    content += `\n\n**Task List (${taskList.length} ${taskList.length === 1 ? "item" : "items"}):**\n`;
    taskList.forEach((task, index: number) => {
      const statusMap = {
        todo: "⏳",
        in_progress: "🔄",
        done: "✅",
      };
      const statusIcon =
        statusMap[task.status as keyof typeof statusMap] || "❓";
      content += `\n${index + 1}. ${statusIcon} **[${task.status.toUpperCase().replace("_", " ")}]** ${task.title}`;
      if (task.notes) {
        content += `\n   *Notes: ${task.notes}*`;
      }
    });
  } else if (command === "plan") {
    content += "\n\n**Task List:** Empty";
  }

  if (
    "content" in observation &&
    observation.content &&
    typeof observation.content === "string" &&
    observation.content.trim()
  ) {
    content += `\n\n**Result:** ${observation.content.trim()}`;
  }

  return content;
};

const getThinkObservationContent = (
  event: ObservationEvent<ThinkObservation>,
): string =>
  (event.observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

const getFinishObservationContent = (
  event: ObservationEvent<FinishObservation>,
): string => {
  const textContent = (event.observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  return event.observation.is_error ? `**Error:**\n${textContent}` : textContent;
};

const getGlobObservationContent = (
  event: ObservationEvent<GlobObservation>,
): string => {
  const { observation } = event;
  const textContent = (observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  let content = `**Pattern:** \`${observation.pattern}\`\n`;
  content += `**Search Path:** \`${observation.search_path}\`\n\n`;

  if (observation.is_error) {
    content += `**Error:**\n${textContent}`;
  } else if (observation.files.length === 0) {
    content += "**Result:** No files found.";
  } else {
    content += `**Files Found (${observation.files.length}${observation.truncated ? "+, truncated" : ""}):**\n`;
    content += observation.files.map((f) => `- \`${f}\``).join("\n");
  }

  if (content.length > MAX_CONTENT_LENGTH) {
    content = `${content.slice(0, MAX_CONTENT_LENGTH)}...(truncated)`;
  }
  return content;
};

const getGrepObservationContent = (
  event: ObservationEvent<GrepObservation>,
): string => {
  const { observation } = event;
  const textContent = (observation.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

  let content = `**Pattern:** \`${observation.pattern}\`\n`;
  content += `**Search Path:** \`${observation.search_path}\`\n`;
  if (observation.include_pattern) {
    content += `**Include:** \`${observation.include_pattern}\`\n`;
  }
  content += "\n";

  if (observation.is_error) {
    content += `**Error:**\n${textContent}`;
  } else if (observation.matches.length === 0) {
    content += "**Result:** No matches found.";
  } else {
    content += `**Matches (${observation.matches.length}${observation.truncated ? "+, truncated" : ""}):**\n`;
    content += observation.matches.map((f) => `- \`${f}\``).join("\n");
  }

  if (content.length > MAX_CONTENT_LENGTH) {
    content = `${content.slice(0, MAX_CONTENT_LENGTH)}...(truncated)`;
  }
  return content;
};

export const getObservationContent = (
  event: ObservationEvent,
  lang: Language = "zh-CN",
): string => {
  const observationType = event.observation.kind;

  switch (observationType) {
    case "FileEditorObservation":
    case "StrReplaceEditorObservation":
      return getFileEditorObservationContent(
        event as ObservationEvent<
          FileEditorObservation | StrReplaceEditorObservation
        >,
      );
    case "ExecuteBashObservation":
    case "TerminalObservation":
      return getTerminalObservationContent(
        event as ObservationEvent<ExecuteBashObservation | TerminalObservation>,
        lang,
      );
    case "BrowserObservation":
      return getBrowserObservationContent(
        event as ObservationEvent<BrowserObservation>,
      );
    case "MCPToolObservation":
      return getMCPToolObservationContent(
        event as ObservationEvent<MCPToolObservation>,
      );
    case "TaskTrackerObservation":
      return getTaskTrackerObservationContent(
        event as ObservationEvent<TaskTrackerObservation>,
      );
    case "ThinkObservation":
      return getThinkObservationContent(
        event as ObservationEvent<ThinkObservation>,
      );
    case "FinishObservation":
      return getFinishObservationContent(
        event as ObservationEvent<FinishObservation>,
      );
    case "GlobObservation":
      return getGlobObservationContent(
        event as ObservationEvent<GlobObservation>,
      );
    case "GrepObservation":
      return getGrepObservationContent(
        event as ObservationEvent<GrepObservation>,
      );
    case "InvokeSkillObservation":
      return getInvokeSkillObservationContent(
        event as ObservationEvent<InvokeSkillObservation>,
      );
    default:
      return getDefaultEventContent(event);
  }
};

// =============================================================================
// Bilingual Title Builders (Synchronous WEAVE i18n, zero react-i18next)
// =============================================================================

const MonoPill: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="font-mono-code text-[11.5px] px-1.5 py-0.5 rounded bg-[var(--oh-surface-deep,#F4F4F2)] text-[var(--oh-foreground,#141413)]">
    {children}
  </span>
);

const PathPill: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="font-mono-code text-[11.5px] font-medium text-[var(--oh-foreground,#141413)]">
    {children}
  </span>
);

const isServerFallbackSummary = (summary: string): boolean =>
  /^[a-z][a-z0-9_]*\s*:\s*[[{]/i.test(summary);

export const getActionSummaryTitle = (event: ActionEvent): string | null => {
  const summary = event.summary?.trim().replace(/\s+/g, " ") || "";
  return !summary || isServerFallbackSummary(summary) ? null : summary;
};

const getActionEventTitle = (
  event: OpenHandsEvent,
  lang: Language = "zh-CN",
): React.ReactNode => {
  if (!isActionEvent(event)) return "";
  const isEn = lang === "en-US";
  const summary = getActionSummaryTitle(event);
  if (summary) return summary;

  const { action } = event;
  switch (action.kind) {
    case "ExecuteBashAction":
    case "TerminalAction": {
      const cmd = trimEventTitleText(
        (action as ExecuteBashAction | TerminalAction).command || "",
        80,
      );
      return (
        <>
          {isEn ? "Running " : "正在执行 "}
          <MonoPill>{cmd}</MonoPill>
        </>
      );
    }
    case "FileEditorAction":
    case "StrReplaceEditorAction": {
      const ed = action as FileEditorAction | StrReplaceEditorAction;
      const verb =
        ed.command === "view"
          ? isEn
            ? "Reading "
            : "读取文件 "
          : ed.command === "create"
            ? isEn
              ? "Writing "
              : "创建文件 "
            : isEn
              ? "Editing "
              : "编辑文件 ";
      return (
        <>
          {verb}
          <PathPill>{ed.path}</PathPill>
        </>
      );
    }
    case "MCPToolAction":
      return isEn
        ? `Calling MCP tool ${event.tool_name}`
        : `调用 MCP 工具 ${event.tool_name}`;
    case "InvokeSkillAction":
      return isEn
        ? `Invoking skill ${(action as InvokeSkillAction).name}`
        : `调用技能 ${(action as InvokeSkillAction).name}`;
    case "TaskAction":
      return isEn
        ? `Delegating to ${(action as { subagent_type?: string }).subagent_type || "subagent"}`
        : `委派子代理 ${(action as { subagent_type?: string }).subagent_type || ""}`;
    case "ThinkAction":
      return isEn ? "Thinking" : "思考中";
    case "FinishAction":
      return isEn ? "Finished" : "已完成";
    case "TaskTrackerAction":
      return isEn ? "Updating task tracker" : "更新任务清单";
    case "GrepAction": {
      const pat = trimEventTitleText((action as GrepAction).pattern || "", 50);
      return (
        <>
          {isEn ? "Searching for " : "搜索内容 "}
          <MonoPill>{pat}</MonoPill>
        </>
      );
    }
    case "GlobAction": {
      const pat = trimEventTitleText((action as GlobAction).pattern || "", 50);
      return (
        <>
          {isEn ? "Finding files " : "查找文件 "}
          <MonoPill>{pat}</MonoPill>
        </>
      );
    }
    case "BrowserNavigateAction":
    case "BrowserClickAction":
    case "BrowserTypeAction":
    case "BrowserGetStateAction":
    case "BrowserGetContentAction":
    case "BrowserScrollAction":
    case "BrowserGoBackAction":
    case "BrowserListTabsAction":
    case "BrowserSwitchTabAction":
    case "BrowserCloseTabAction":
      return isEn ? "Browsing web" : "浏览网页";
    default:
      return String(action.kind).replace("Action", "").toUpperCase();
  }
};

const getObservationEventTitle = (
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
  lang: Language = "zh-CN",
): React.ReactNode => {
  if (!isObservationEvent(event)) return "";
  const isEn = lang === "en-US";

  if (correspondingAction) {
    const summaryTitle = getActionSummaryTitle(correspondingAction);
    if (summaryTitle) return summaryTitle;
  }

  const { observation } = event;
  switch (observation.kind) {
    case "ExecuteBashObservation":
    case "TerminalObservation": {
      const cmd = (observation as ExecuteBashObservation | TerminalObservation)
        .command;
      const trimmed = cmd ? trimEventTitleText(cmd, 80) : "";
      return (
        <>
          {isEn ? "Ran " : "已执行 "}
          {trimmed ? <MonoPill>{trimmed}</MonoPill> : isEn ? "command" : "命令"}
        </>
      );
    }
    case "FileEditorObservation":
    case "StrReplaceEditorObservation": {
      const ed = observation as
        | FileEditorObservation
        | StrReplaceEditorObservation;
      const verb =
        ed.command === "view"
          ? isEn
            ? "Read "
            : "已读取 "
          : ed.command === "create"
            ? isEn
              ? "Wrote "
              : "已写入 "
            : isEn
              ? "Edited "
              : "已编辑 ";
      const path =
        ed.path ||
        (correspondingAction && "path" in correspondingAction.action
          ? String(correspondingAction.action.path || "")
          : "");
      return (
        <>
          {verb}
          <PathPill>{path}</PathPill>
        </>
      );
    }
    case "MCPToolObservation":
      return isEn
        ? `MCP: ${(observation as MCPToolObservation).tool_name || event.tool_name}`
        : `MCP 工具：${(observation as MCPToolObservation).tool_name || event.tool_name}`;
    case "InvokeSkillObservation":
      return isEn
        ? `Skill: ${(observation as InvokeSkillObservation).skill_name}`
        : `技能：${(observation as InvokeSkillObservation).skill_name}`;
    case "TaskObservation":
      return isEn
        ? `Subagent: ${(observation as { subagent?: string }).subagent || ""}`
        : `子代理：${(observation as { subagent?: string }).subagent || ""}`;
    case "BrowserObservation":
      return isEn ? "Browsed web" : "网页浏览";
    case "TaskTrackerObservation":
      return (observation as TaskTrackerObservation).command === "plan"
        ? isEn
          ? "Updated task list"
          : "已更新任务清单"
        : isEn
          ? "Viewed task list"
          : "已查看任务清单";
    case "ThinkObservation":
      return isEn ? "Thought" : "思考完成";
    case "GlobObservation": {
      const pat = trimEventTitleText(
        (observation as GlobObservation).pattern || "",
        50,
      );
      return (
        <>
          {isEn ? "Matched files " : "文件匹配 "}
          <MonoPill>{pat}</MonoPill>
        </>
      );
    }
    case "GrepObservation": {
      const pat = trimEventTitleText(
        (observation as GrepObservation).pattern || "",
        50,
      );
      return (
        <>
          {isEn ? "Searched " : "搜索 "}
          <MonoPill>{pat}</MonoPill>
        </>
      );
    }
    default:
      return String(observation.kind).replace("Observation", "").toUpperCase();
  }
};

export interface GetEventContentOptions {
  lang?: Language;
  resolveBody?: (
    event: OpenHandsEvent,
    correspondingAction?: ActionEvent,
  ) => React.ReactNode | null;
}

export const getEventContent = (
  event: OpenHandsEvent | SkillReadyEvent,
  correspondingAction?: ActionEvent,
  options?: GetEventContentOptions | Language,
): { title: React.ReactNode; details: string | React.ReactNode } => {
  const opts: GetEventContentOptions =
    typeof options === "string" ? { lang: options } : (options ?? {});
  const lang: Language = opts.lang ?? "zh-CN";
  const isEn = lang === "en-US";

  let title: React.ReactNode = "";
  let details: string | React.ReactNode = "";

  if (isSkillReadyEvent(event)) {
    title = isEn ? "Skill Ready" : "技能就绪";
    details = event._skillReadyContent;
  } else if (isWeaveApprovalEvent(event)) {
    title = isEn ? "Approval Gate" : "人工审批节点";
    details = event.message.content;
  } else if (isWeaveDiffEvent(event)) {
    title = isEn ? "Code Changes" : "代码改动摘要";
    details = event.message.content;
  } else if (isWeaveSystemEvent(event)) {
    title = event.senderName || (isEn ? "System Notice" : "系统通知");
    details = event.content;
  } else if (isActionEvent(event)) {
    title = getActionEventTitle(event, lang);
    details =
      opts.resolveBody?.(event) ?? getActionContent(event, lang);
  } else if (isObservationEvent(event)) {
    title = getObservationEventTitle(event, correspondingAction, lang);
    details =
      opts.resolveBody?.(event, correspondingAction) ??
      getObservationContent(event, lang);
  } else if (isUserRejectObservation(event)) {
    if (correspondingAction) {
      title = getActionEventTitle(correspondingAction, lang);
      details =
        opts.resolveBody?.(correspondingAction) ??
        getActionContent(correspondingAction, lang);
    } else {
      title = event.tool_name;
      details = event.rejection_reason;
    }
  } else if (isACPToolCallEvent(event)) {
    title = event.title;
    details =
      typeof event.raw_output === "string"
        ? event.raw_output
        : JSON.stringify(event.raw_output ?? event.raw_input ?? "", null, 2);
  }

  return {
    title: title || (isEn ? "Unknown event" : "未知事件"),
    details,
  };
};
