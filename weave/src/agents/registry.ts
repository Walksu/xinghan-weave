import { ManualWorkspace } from "./manual";
import { OpenHandsCoderWorkspace } from "./openhands_coder";
import type { AgentWorkspacePlugin } from "./types";

export const RESERVED_AGENT_EXTENSION_IDS = [
  "product_writing",
  "content_ops",
] as const;

export const AGENT_PLUGINS: Record<string, AgentWorkspacePlugin> = {
  openhands_coder: {
    id: "openhands_coder",
    labelZh: "OpenHands 编码 Agent",
    labelEn: "OpenHands Coder",
    descriptionZh: "全功能软件工程与代码库执行工作区",
    descriptionEn:
      "Full-featured software engineering & repository execution workspace",
    supportsCodingControls: true,
    supportsAttachments: true,
    Workspace: OpenHandsCoderWorkspace,
  },
  manual: {
    id: "manual",
    labelZh: "仅人工协作",
    labelEn: "Manual",
    descriptionZh: "纯人工协作讨论与审批工作区（无编码执行控制）",
    descriptionEn:
      "Human collaboration and approval workspace without coding controls",
    supportsCodingControls: false,
    supportsAttachments: false,
    Workspace: ManualWorkspace,
  },
};

export function registerAgentPlugin(plugin: AgentWorkspacePlugin): void {
  if (!plugin?.id) return;
  AGENT_PLUGINS[plugin.id] = plugin;
}

export function getRegisteredAgentPlugins(): AgentWorkspacePlugin[] {
  return Object.values(AGENT_PLUGINS);
}

export function resolveAgentPlugin(
  agentType?: string | null,
): AgentWorkspacePlugin {
  if (
    agentType &&
    Object.prototype.hasOwnProperty.call(AGENT_PLUGINS, agentType)
  ) {
    return AGENT_PLUGINS[agentType];
  }
  return AGENT_PLUGINS.manual;
}
