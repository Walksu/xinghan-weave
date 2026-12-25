import type { WeaveMessage } from "../../../types/weave";

// =============================================================================
// Core Primitive & Common Types (ported without @openhands/typescript-client)
// =============================================================================

export type EventID = string;
export type ToolCallID = string;

export type SourceType =
  | "agent"
  | "user"
  | "environment"
  | "system"
  | "hook";

export enum SecurityRisk {
  UNKNOWN = "UNKNOWN",
  LOW = "LOW",
  MEDIUM = "MEDIUM",
  HIGH = "HIGH",
}

export type ExecutionStatus =
  | "idle"
  | "running"
  | "paused"
  | "waiting_for_confirmation"
  | "finished"
  | "stuck"
  | "error"
  | string;

export interface TaskItem {
  title: string;
  notes: string;
  status: "todo" | "in_progress" | "done";
}

export interface CmdOutputMetadata {
  exit_code: number;
  pid: number;
  username: string | null;
  hostname: string | null;
  working_dir: string | null;
  py_interpreter_path: string | null;
  prefix: string;
  suffix: string;
}

export interface TextContent {
  type: "text";
  text: string;
  cache_prompt?: boolean;
}

export interface ImageContent {
  type: "image";
  image_urls: string[];
  cache_prompt?: boolean;
}

export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
  signature: string;
}

export interface RedactedThinkingBlock {
  type: "redacted_thinking";
  data: string;
}

export interface ChatCompletionMessageToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatCompletionToolParam {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface CriticResult {
  score: number;
  message?: string | null;
  [key: string]: unknown;
}

export interface BaseEvent {
  id: EventID;
  timestamp: string;
  source: SourceType;
}

export interface Message {
  role: "user" | "system" | "assistant" | "tool";
  content: (TextContent | ImageContent)[];
  cache_enabled?: boolean;
  vision_enabled?: boolean;
  tool_calls?: ChatCompletionMessageToolCall[];
  reasoning_content?: string | null;
  thinking_blocks?: (ThinkingBlock | RedactedThinkingBlock)[];
  name?: string;
  tool_call_id?: ToolCallID;
}

// =============================================================================
// Action Types
// =============================================================================

export type ActionEventType =
  | "AskUserAction"
  | "AskUserForConversationAction"
  | "MCPToolAction"
  | "FinishAction"
  | "ThinkAction"
  | "ExecuteBashAction"
  | "TerminalAction"
  | "FileEditorAction"
  | "StrReplaceEditorAction"
  | "TaskTrackerAction"
  | "PlanningFileEditorAction"
  | "BrowserNavigateAction"
  | "BrowserClickAction"
  | "BrowserTypeAction"
  | "BrowserGetStateAction"
  | "BrowserGetContentAction"
  | "BrowserScrollAction"
  | "BrowserGoBackAction"
  | "BrowserListTabsAction"
  | "BrowserSwitchTabAction"
  | "BrowserCloseTabAction"
  | "GlobAction"
  | "GrepAction"
  | "InvokeSkillAction"
  | "TaskAction"
  | "SwitchLLMAction"
  | (string & {});

export interface ActionBase<T extends ActionEventType = ActionEventType> {
  kind: T;
}

export interface AskUserAction extends ActionBase<
  "AskUserAction" | "AskUserForConversationAction"
> {
  question?: string;
  options?: string[];
  for_conversation?: string | null;
  [key: string]: unknown;
}

export interface MCPToolAction extends ActionBase<"MCPToolAction"> {
  data: Record<string, unknown>;
}

export interface FinishAction extends ActionBase<"FinishAction"> {
  message: string;
}

export interface ThinkAction extends ActionBase<"ThinkAction"> {
  thought: string;
}

export interface ExecuteBashAction extends ActionBase<"ExecuteBashAction"> {
  command: string;
  is_input: boolean;
  timeout: number | null;
  reset: boolean;
}

export interface TerminalAction extends ActionBase<"TerminalAction"> {
  command: string;
  is_input: boolean;
  timeout: number | null;
  reset: boolean;
}

export interface FileEditorAction extends ActionBase<"FileEditorAction"> {
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  path: string;
  file_text: string | null;
  old_str: string | null;
  new_str: string | null;
  insert_line: number | null;
  view_range: [number, number] | null;
}

export interface StrReplaceEditorAction extends ActionBase<"StrReplaceEditorAction"> {
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  path: string;
  file_text: string | null;
  old_str: string | null;
  new_str: string | null;
  insert_line: number | null;
  view_range: [number, number] | null;
}

export interface PlanningFileEditorAction extends ActionBase<"PlanningFileEditorAction"> {
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  path: string;
  file_text: string | null;
  old_str: string | null;
  new_str: string | null;
  insert_line: number | null;
  view_range: [number, number] | null;
}

export interface TaskTrackerAction extends ActionBase<"TaskTrackerAction"> {
  command: "view" | "plan";
  task_list: TaskItem[];
}

export interface BrowserNavigateAction extends ActionBase<"BrowserNavigateAction"> {
  url: string;
  new_tab: boolean;
}

export interface BrowserClickAction extends ActionBase<"BrowserClickAction"> {
  index: number;
  new_tab: boolean;
}

export interface BrowserTypeAction extends ActionBase<"BrowserTypeAction"> {
  index: number;
  text: string;
}

export interface BrowserGetStateAction extends ActionBase<"BrowserGetStateAction"> {
  include_screenshot: boolean;
}

export interface BrowserGetContentAction extends ActionBase<"BrowserGetContentAction"> {
  extract_links: boolean;
  start_from_char: number;
}

export interface BrowserScrollAction extends ActionBase<"BrowserScrollAction"> {
  direction: "up" | "down";
}

export interface BrowserGoBackAction extends ActionBase<"BrowserGoBackAction"> {}
export interface BrowserListTabsAction extends ActionBase<"BrowserListTabsAction"> {}

export interface BrowserSwitchTabAction extends ActionBase<"BrowserSwitchTabAction"> {
  tab_id: string;
}

export interface BrowserCloseTabAction extends ActionBase<"BrowserCloseTabAction"> {
  tab_id: string;
}

export interface GlobAction extends ActionBase<"GlobAction"> {
  pattern: string;
  path: string | null;
}

export interface GrepAction extends ActionBase<"GrepAction"> {
  pattern: string;
  path: string | null;
  include: string | null;
}

export interface InvokeSkillAction extends ActionBase<"InvokeSkillAction"> {
  name: string;
}

export interface TaskAction extends ActionBase<"TaskAction"> {
  prompt: string;
  subagent_type: string;
  description?: string | null;
  resume?: string | null;
}

export interface SwitchLLMAction extends ActionBase<"SwitchLLMAction"> {
  profile_name: string;
  reason: string;
}

export interface GenericAction extends ActionBase<string> {
  [key: string]: unknown;
}

export type Action =
  | AskUserAction
  | MCPToolAction
  | FinishAction
  | ThinkAction
  | ExecuteBashAction
  | TerminalAction
  | FileEditorAction
  | StrReplaceEditorAction
  | TaskTrackerAction
  | PlanningFileEditorAction
  | BrowserNavigateAction
  | BrowserClickAction
  | BrowserTypeAction
  | BrowserGetStateAction
  | BrowserGetContentAction
  | BrowserScrollAction
  | BrowserGoBackAction
  | BrowserListTabsAction
  | BrowserSwitchTabAction
  | BrowserCloseTabAction
  | GlobAction
  | GrepAction
  | InvokeSkillAction
  | TaskAction
  | SwitchLLMAction
  | GenericAction;

// =============================================================================
// Observation Types
// =============================================================================

export type ObservationEventType =
  | "AskUserObservation"
  | "MCPToolObservation"
  | "FinishObservation"
  | "ThinkObservation"
  | "BrowserObservation"
  | "ExecuteBashObservation"
  | "TerminalObservation"
  | "FileEditorObservation"
  | "StrReplaceEditorObservation"
  | "TaskTrackerObservation"
  | "PlanningFileEditorObservation"
  | "GlobObservation"
  | "GrepObservation"
  | "InvokeSkillObservation"
  | "TaskObservation"
  | "SwitchLLMObservation"
  | "ClassifyAndSwitchLLMObservation"
  | "ClientToolObservation"
  | (string & {});

export interface ObservationBase<
  T extends ObservationEventType = ObservationEventType,
> {
  kind: T;
}

export interface AskUserObservation extends ObservationBase<"AskUserObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error?: boolean;
  [key: string]: unknown;
}

export interface MCPToolObservation extends ObservationBase<"MCPToolObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  tool_name: string;
}

export interface FinishObservation extends ObservationBase<"FinishObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
}

export interface ThinkObservation extends ObservationBase<"ThinkObservation"> {
  content: Array<TextContent | ImageContent>;
}

export interface BrowserObservation extends ObservationBase<"BrowserObservation"> {
  output: string;
  error: string | null;
  screenshot_data: string | null;
  content?: Array<TextContent | ImageContent>;
}

export interface ExecuteBashObservation extends ObservationBase<"ExecuteBashObservation"> {
  content: Array<TextContent | ImageContent>;
  command: string | null;
  exit_code: number | null;
  error: boolean;
  timeout: boolean;
  metadata: CmdOutputMetadata;
}

export interface TerminalObservation extends ObservationBase<"TerminalObservation"> {
  content: Array<TextContent | ImageContent>;
  command: string | null;
  exit_code: number | null;
  is_error: boolean;
  timeout: boolean;
  metadata: CmdOutputMetadata;
}

export interface FileEditorObservation extends ObservationBase<"FileEditorObservation"> {
  content?: Array<TextContent | ImageContent>;
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  output: string;
  path: string | null;
  prev_exist: boolean;
  old_content: string | null;
  new_content: string | null;
  error: string | null;
}

export interface StrReplaceEditorObservation extends ObservationBase<"StrReplaceEditorObservation"> {
  content?: Array<TextContent | ImageContent>;
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  output: string;
  path: string | null;
  prev_exist: boolean;
  old_content: string | null;
  new_content: string | null;
  error: string | null;
}

export interface TaskTrackerObservation extends ObservationBase<"TaskTrackerObservation"> {
  content: string;
  command: string;
  task_list: TaskItem[];
}

export interface PlanningFileEditorObservation extends ObservationBase<"PlanningFileEditorObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  command: "view" | "create" | "str_replace" | "insert" | "undo_edit";
  path: string | null;
  prev_exist: boolean;
  old_content: string | null;
  new_content: string | null;
}

export interface GlobObservation extends ObservationBase<"GlobObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  files: string[];
  pattern: string;
  search_path: string;
  truncated: boolean;
}

export interface GrepObservation extends ObservationBase<"GrepObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  matches: string[];
  pattern: string;
  search_path: string;
  include_pattern: string | null;
  truncated: boolean;
}

export interface InvokeSkillObservation extends ObservationBase<"InvokeSkillObservation"> {
  skill_name: string;
  content: Array<TextContent | ImageContent>;
  is_error?: boolean;
}

export interface TaskObservation extends ObservationBase<"TaskObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error?: boolean;
  task_id: string;
  subagent: string;
  status: string;
}

export interface SwitchLLMObservation extends ObservationBase<"SwitchLLMObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  profile_name: string;
  reason: string | null;
  active_model: string | null;
}

export interface ClassifyAndSwitchLLMObservation extends ObservationBase<"ClassifyAndSwitchLLMObservation"> {
  content: Array<TextContent | ImageContent>;
  is_error: boolean;
  chosen_class: string | null;
  model: string | null;
  active_model: string | null;
}

export interface GenericObservation extends ObservationBase<string> {
  content?: Array<TextContent | ImageContent> | string;
  is_error?: boolean;
  output?: string;
  [key: string]: unknown;
}

export type Observation =
  | AskUserObservation
  | MCPToolObservation
  | FinishObservation
  | ThinkObservation
  | BrowserObservation
  | ExecuteBashObservation
  | TerminalObservation
  | FileEditorObservation
  | StrReplaceEditorObservation
  | TaskTrackerObservation
  | PlanningFileEditorObservation
  | GlobObservation
  | GrepObservation
  | InvokeSkillObservation
  | TaskObservation
  | SwitchLLMObservation
  | ClassifyAndSwitchLLMObservation
  | GenericObservation;

// =============================================================================
// Event Union Types
// =============================================================================

export interface ActionEvent<T extends Action = Action> extends BaseEvent {
  thought: TextContent[];
  reasoning_content?: string | null;
  thinking_blocks: (ThinkingBlock | RedactedThinkingBlock)[];
  action: T;
  tool_name: string;
  tool_call_id: ToolCallID;
  tool_call: ChatCompletionMessageToolCall;
  llm_response_id: EventID;
  security_risk: SecurityRisk;
  critic_result?: CriticResult | null;
  summary?: string | null;
}

export interface ObservationBaseEvent extends BaseEvent {
  source: "environment";
  tool_name: string;
  tool_call_id: ToolCallID;
}

export interface ObservationEvent<
  T extends Observation = Observation,
> extends ObservationBaseEvent {
  observation: T;
  action_id: EventID;
}

export interface UserRejectObservation extends ObservationBaseEvent {
  rejection_reason: string;
  action_id: EventID;
}

export interface AgentErrorEvent extends BaseEvent {
  kind?: "AgentErrorEvent";
  source: "agent";
  tool_name: string;
  tool_call_id: ToolCallID;
  error: string;
}

export interface MessageEvent extends BaseEvent {
  sender?: string | null;
  llm_message: Message;
  activated_skills: string[];
  extended_content: TextContent[];
  critic_result?: CriticResult | null;
}

export interface SystemPromptEvent extends BaseEvent {
  source: "agent";
  system_prompt: TextContent;
  tools: ChatCompletionToolParam[];
  dynamic_context?: TextContent;
}

export interface CondensationEvent extends BaseEvent {
  kind: "Condensation";
  source: "environment";
  forgotten_event_ids: EventID[];
  summary?: string;
  summary_offset?: number;
}

export interface CondensationRequestEvent extends BaseEvent {
  kind: "CondensationRequest";
  source: "environment";
}

export interface CondensationSummaryEvent extends BaseEvent {
  kind: "CondensationSummaryEvent";
  source: "environment";
  summary: string;
}

export interface ConversationState {
  execution_status: ExecutionStatus;
  stats?: Record<string, unknown>;
}

export interface GoalVerdict {
  score: number;
  complete: boolean;
  missing: string;
}

export interface GoalStatus {
  active: boolean;
  status: "running" | "complete" | "capped" | "interrupted";
  iteration: number;
  max_iterations: number;
  objective: string;
  verdict: GoalVerdict | null;
}

interface ConversationStateUpdateEventBase extends BaseEvent {
  kind: "ConversationStateUpdateEvent";
  source: "environment";
  key: "full_state" | "execution_status" | "stats" | "goal";
  value:
    | ConversationState
    | ExecutionStatus
    | Record<string, unknown>
    | GoalStatus;
}

export interface ConversationStateUpdateEventFullState extends ConversationStateUpdateEventBase {
  key: "full_state";
  value: ConversationState;
}

export interface ConversationStateUpdateEventAgentStatus extends ConversationStateUpdateEventBase {
  key: "execution_status";
  value: ExecutionStatus;
}

export interface ConversationStateUpdateEventStats extends ConversationStateUpdateEventBase {
  key: "stats";
  value: Record<string, unknown>;
}

export interface ConversationStateUpdateEventGoal extends ConversationStateUpdateEventBase {
  key: "goal";
  value: GoalStatus;
}

export type ConversationStateUpdateEvent =
  | ConversationStateUpdateEventFullState
  | ConversationStateUpdateEventAgentStatus
  | ConversationStateUpdateEventStats
  | ConversationStateUpdateEventGoal;

export interface ConversationErrorEvent extends BaseEvent {
  kind: "ConversationErrorEvent";
  source: "environment";
  code?: string;
  detail: string;
}

export interface ServerErrorEvent extends BaseEvent {
  kind: "ServerErrorEvent";
  source: "environment";
  code: string;
  detail: string;
}

export type HookEventType =
  | "PreToolUse"
  | "PostToolUse"
  | "UserPromptSubmit"
  | "SessionStart"
  | "SessionEnd"
  | "Stop";

export interface HookExecutionEvent extends BaseEvent {
  kind: "HookExecutionEvent";
  source: "hook";
  hook_event_type: HookEventType;
  hook_command: string;
  success: boolean;
  blocked: boolean;
  exit_code: number | null;
  reason: string | null;
  tool_name: string | null;
  action_id: string | null;
  message_id: string | null;
  stdout: string | null;
  stderr: string | null;
  error: string | null;
  additional_context: string | null;
  hook_input: Record<string, unknown> | null;
}

export type ACPToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "switch_mode"
  | "other";

export type ACPToolCallStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed";

export interface ACPToolCallContentBlock {
  type: string;
  [key: string]: unknown;
}

export interface ACPToolCallEvent extends BaseEvent {
  kind: "ACPToolCallEvent";
  source: "agent";
  tool_call_id: ToolCallID;
  title: string;
  status: ACPToolCallStatus | null;
  tool_kind: ACPToolKind | null;
  raw_input: unknown;
  raw_output: unknown;
  content: ACPToolCallContentBlock[] | null;
  is_error: boolean;
}

export interface PauseEvent extends BaseEvent {
  kind?: "PauseEvent";
  source: "user";
}

export interface StreamingDeltaEvent extends BaseEvent {
  kind: "StreamingDeltaEvent";
  source: "agent";
  content: string | null;
  reasoning_content: string | null;
  attempt?: number;
}

export interface SkillReadyItem {
  name: string;
  content: string;
}

export interface SkillReadyEvent extends BaseEvent {
  _isSkillReadyEvent: true;
  _skillReadyContent: string;
  _skillReadyItems: SkillReadyItem[];
}

// =============================================================================
// WEAVE-Specific Interleaved Events
// =============================================================================

export interface WeaveApprovalEvent extends BaseEvent {
  kind: "WeaveApprovalEvent";
  source: "system";
  message: WeaveMessage;
}

export interface WeaveDiffEvent extends BaseEvent {
  kind: "WeaveDiffEvent";
  source: "system";
  message: WeaveMessage;
}

export interface WeaveSystemEvent extends BaseEvent {
  kind: "WeaveSystemEvent";
  source: "system";
  level: "info" | "warning" | "error";
  senderName: string;
  content: string;
  code?: string;
  detail?: string;
  message: WeaveMessage;
}

export type OpenHandsEvent =
  | ActionEvent
  | MessageEvent
  | ObservationEvent
  | UserRejectObservation
  | AgentErrorEvent
  | SystemPromptEvent
  | ACPToolCallEvent
  | HookExecutionEvent
  | CondensationEvent
  | CondensationRequestEvent
  | CondensationSummaryEvent
  | ConversationStateUpdateEvent
  | ConversationErrorEvent
  | PauseEvent
  | ServerErrorEvent
  | StreamingDeltaEvent
  | WeaveApprovalEvent
  | WeaveDiffEvent
  | WeaveSystemEvent;

export type UIEvent = OpenHandsEvent & {
  isFromPlanningAgent?: boolean;
  seq?: number;
};

export type OHEvent = UIEvent;
