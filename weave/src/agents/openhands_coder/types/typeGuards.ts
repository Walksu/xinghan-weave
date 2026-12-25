import type {
  ACPToolCallEvent,
  ActionEvent,
  AgentErrorEvent,
  BaseEvent,
  BrowserNavigateAction,
  BrowserObservation,
  ClassifyAndSwitchLLMObservation,
  CondensationEvent,
  ConversationErrorEvent,
  ConversationStateUpdateEvent,
  ConversationStateUpdateEventAgentStatus,
  ConversationStateUpdateEventFullState,
  ConversationStateUpdateEventGoal,
  ConversationStateUpdateEventStats,
  ExecuteBashAction,
  ExecuteBashObservation,
  HookExecutionEvent,
  MessageEvent,
  ObservationEvent,
  OpenHandsEvent,
  PlanningFileEditorObservation,
  ServerErrorEvent,
  SkillReadyEvent,
  SourceType,
  StreamingDeltaEvent,
  SwitchLLMObservation,
  SystemPromptEvent,
  TerminalAction,
  TerminalObservation,
  UserRejectObservation,
  WeaveApprovalEvent,
  WeaveDiffEvent,
  WeaveSystemEvent,
} from "./ohEvents";

const EVENT_SOURCES: Record<SourceType, true> = {
  agent: true,
  user: true,
  environment: true,
  system: true,
  hook: true,
};

function isEventSource(value: string): value is SourceType {
  return Object.prototype.hasOwnProperty.call(EVENT_SOURCES, value);
}

export function isBaseEvent(value: unknown): value is BaseEvent {
  return (
    value !== null &&
    typeof value === "object" &&
    "id" in value &&
    "timestamp" in value &&
    "source" in value &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.timestamp === "string" &&
    value.timestamp.length > 0 &&
    typeof value.source === "string" &&
    isEventSource(value.source)
  );
}

export const isObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent =>
  event.source === "environment" &&
  "action_id" in event &&
  "observation" in event &&
  event.observation !== null &&
  typeof event.observation === "object" &&
  "kind" in event.observation;

export const isUserRejectObservation = (
  event: OpenHandsEvent,
): event is UserRejectObservation =>
  event.source === "environment" &&
  "action_id" in event &&
  "rejection_reason" in event;

export const isAgentErrorEvent = (
  event: OpenHandsEvent,
): event is AgentErrorEvent =>
  event.source === "agent" &&
  "tool_name" in event &&
  "tool_call_id" in event &&
  "error" in event &&
  typeof event.tool_name === "string" &&
  typeof event.tool_call_id === "string" &&
  typeof event.error === "string";

export const isMessageEvent = (event: OpenHandsEvent): event is MessageEvent =>
  "llm_message" in event &&
  typeof event.llm_message === "object" &&
  event.llm_message !== null &&
  "role" in event.llm_message &&
  "content" in event.llm_message;

export const isUserMessageEvent = (
  event: OpenHandsEvent,
): event is MessageEvent =>
  isMessageEvent(event) && event.llm_message.role === "user";

export const isActionEvent = (event: OpenHandsEvent): event is ActionEvent =>
  event.source === "agent" &&
  "action" in event &&
  event.action !== null &&
  typeof event.action === "object" &&
  "kind" in event.action &&
  "tool_name" in event &&
  "tool_call_id" in event &&
  typeof event.tool_name === "string" &&
  typeof event.tool_call_id === "string";

export const isExecuteBashActionEvent = (
  event: OpenHandsEvent,
): event is ActionEvent<ExecuteBashAction | TerminalAction> =>
  isActionEvent(event) &&
  (event.action.kind === "ExecuteBashAction" ||
    event.action.kind === "TerminalAction");

export const isExecuteBashObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent<ExecuteBashObservation | TerminalObservation> =>
  isObservationEvent(event) &&
  (event.observation.kind === "ExecuteBashObservation" ||
    event.observation.kind === "TerminalObservation");

export const isPlanningFileEditorObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent<PlanningFileEditorObservation> =>
  isObservationEvent(event) &&
  event.observation.kind === "PlanningFileEditorObservation";

export const isBrowserObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent<BrowserObservation> =>
  isObservationEvent(event) && event.observation.kind === "BrowserObservation";

export const isSwitchLLMObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent<SwitchLLMObservation> =>
  isObservationEvent(event) &&
  event.observation.kind === "SwitchLLMObservation";

export const isClassifyAndSwitchLLMObservationEvent = (
  event: OpenHandsEvent,
): event is ObservationEvent<ClassifyAndSwitchLLMObservation> =>
  isObservationEvent(event) &&
  event.observation.kind === "ClassifyAndSwitchLLMObservation";

export const isBrowserNavigateActionEvent = (
  event: OpenHandsEvent,
): event is ActionEvent<BrowserNavigateAction> =>
  isActionEvent(event) && event.action.kind === "BrowserNavigateAction";

export const isSystemPromptEvent = (
  event: OpenHandsEvent,
): event is SystemPromptEvent =>
  event.source === "agent" &&
  "system_prompt" in event &&
  "tools" in event &&
  typeof event.system_prompt === "object" &&
  Array.isArray(event.tools);

export const isConversationStateUpdateEvent = (
  event: OpenHandsEvent,
): event is ConversationStateUpdateEvent =>
  "kind" in event && event.kind === "ConversationStateUpdateEvent";

export const isFullStateConversationStateUpdateEvent = (
  event: ConversationStateUpdateEvent,
): event is ConversationStateUpdateEventFullState => event.key === "full_state";

export const isAgentStatusConversationStateUpdateEvent = (
  event: ConversationStateUpdateEvent,
): event is ConversationStateUpdateEventAgentStatus =>
  event.key === "execution_status";

export const isStatsConversationStateUpdateEvent = (
  event: ConversationStateUpdateEvent,
): event is ConversationStateUpdateEventStats => event.key === "stats";

export const isGoalConversationStateUpdateEvent = (
  event: ConversationStateUpdateEvent,
): event is ConversationStateUpdateEventGoal => event.key === "goal";

export const isConversationErrorEvent = (
  event: OpenHandsEvent,
): event is ConversationErrorEvent =>
  "kind" in event && event.kind === "ConversationErrorEvent";

export const isServerErrorEvent = (
  event: OpenHandsEvent,
): event is ServerErrorEvent =>
  "kind" in event && event.kind === "ServerErrorEvent";

export const isDisplayableErrorEvent = (event: OpenHandsEvent): boolean =>
  isConversationErrorEvent(event) || isServerErrorEvent(event);

export const isHookExecutionEvent = (
  event: OpenHandsEvent,
): event is HookExecutionEvent =>
  "kind" in event && event.kind === "HookExecutionEvent";

export const isACPToolCallEvent = (
  event: OpenHandsEvent,
): event is ACPToolCallEvent =>
  "kind" in event && event.kind === "ACPToolCallEvent";

export const isStreamingDeltaEvent = (
  event: OpenHandsEvent,
): event is StreamingDeltaEvent =>
  "kind" in event && event.kind === "StreamingDeltaEvent";

export const isCondensationEvent = (
  event: OpenHandsEvent,
): event is CondensationEvent =>
  "kind" in event && event.kind === "Condensation";

export const isSkillReadyEvent = (event: unknown): event is SkillReadyEvent =>
  typeof event === "object" &&
  event !== null &&
  "_isSkillReadyEvent" in event &&
  (event as { _isSkillReadyEvent?: unknown })._isSkillReadyEvent === true;

export const isWeaveApprovalEvent = (
  event: OpenHandsEvent,
): event is WeaveApprovalEvent =>
  "kind" in event && event.kind === "WeaveApprovalEvent";

export const isWeaveDiffEvent = (
  event: OpenHandsEvent,
): event is WeaveDiffEvent =>
  "kind" in event && event.kind === "WeaveDiffEvent";

export const isWeaveSystemEvent = (
  event: OpenHandsEvent,
): event is WeaveSystemEvent =>
  "kind" in event && event.kind === "WeaveSystemEvent";

export const isWeaveEvent = (
  event: OpenHandsEvent,
): event is WeaveApprovalEvent | WeaveDiffEvent | WeaveSystemEvent =>
  isWeaveApprovalEvent(event) ||
  isWeaveDiffEvent(event) ||
  isWeaveSystemEvent(event);

export function isAgentServerEvent(event: unknown): event is OpenHandsEvent {
  return isBaseEvent(event);
}
