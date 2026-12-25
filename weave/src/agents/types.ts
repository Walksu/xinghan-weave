import type { ComponentType } from "react";
import type { KernelStatus } from "../services/kernelClient";
import type {
  AgentAttachmentInput,
  AgentComposerMeta,
  AgentType,
  ApprovalItem,
  Member,
  TaskVisibility,
  WeaveMessage,
  WeaveTask,
} from "../types/weave";

export type { AgentAttachmentInput, AgentComposerMeta };

export type AgentPluginId =
  | AgentType
  | "product_writing"
  | "content_ops"
  | (string & {});

export interface AgentWorkspaceSharedComponents {
  ChatMessage: ComponentType<{
    message: WeaveMessage;
    senderMember?: Member;
    isCurrentUser?: boolean;
  }>;
  ToolEventRow: ComponentType<{ message: WeaveMessage }>;
  InlineDiffCard: ComponentType<{ message: WeaveMessage }>;
  InlineApprovalCard: ComponentType<{
    message: WeaveMessage;
    approval?: ApprovalItem;
    currentUserId: string;
    onApprove: (approvalId: string) => void;
    onReject: (approvalId: string, note: string) => void;
  }>;
  EmptyThreadState: ComponentType;
}

export interface AgentWorkspaceProps {
  task: WeaveTask;
  messages: WeaveMessage[];
  isLoadingMessages: boolean;
  approvals: ApprovalItem[];
  members: Member[];
  currentUser: Member;
  kernelStatus: KernelStatus | null;
  activeLlmModel: string;
  sharedComponents?: AgentWorkspaceSharedComponents;
  onPauseTask: (taskId: string) => void;
  onResumeTask: (taskId: string) => void;
  onInterruptTask: (taskId: string) => void;
  onUpdateVisibility: (taskId: string, visibility: TaskVisibility) => void;
  onDeleteTask: (taskId: string) => void;
  onApproveApproval: (approvalId: string) => void;
  onRejectApproval: (approvalId: string, note: string) => void;
  onSendComposer: (
    text: string,
    model: string,
    meta?: AgentComposerMeta,
  ) => void | Promise<void>;
}

export interface AgentWorkspacePlugin {
  id: AgentPluginId;
  labelZh: string;
  labelEn: string;
  descriptionZh?: string;
  descriptionEn?: string;
  supportsCodingControls: boolean;
  supportsAttachments?: boolean;
  Workspace: ComponentType<AgentWorkspaceProps>;
}
