import { resolveAgentPlugin } from "../../agents/registry";
import { EmptyThreadState } from "../../agents/shared";
import type {
  AgentComposerMeta,
  AgentWorkspaceSharedComponents,
} from "../../agents/types";
import { useI18n } from "../../services/i18n";
import type { KernelStatus } from "../../services/kernelClient";
import type {
  ApprovalItem,
  Member,
  TaskVisibility,
  WeaveMessage,
  WeaveTask,
} from "../../types/weave";
import { ChatMessage } from "../chat/ChatMessage";
import { InlineApprovalCard } from "../chat/InlineApprovalCard";
import { InlineDiffCard } from "../chat/InlineDiffCard";
import { ToolEventRow } from "../chat/ToolEventRow";

export interface TaskDetailViewProps {
  task: WeaveTask;
  messages: WeaveMessage[];
  isLoadingMessages: boolean;
  approvals: ApprovalItem[];
  members: Member[];
  currentUser: Member;
  kernelStatus: KernelStatus | null;
  activeLlmModel: string;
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

const SHARED_COMPONENTS: AgentWorkspaceSharedComponents = {
  ChatMessage,
  ToolEventRow,
  InlineDiffCard,
  InlineApprovalCard,
  EmptyThreadState,
};

export function TaskDetailView(props: TaskDetailViewProps) {
  const { t } = useI18n();
  const plugin = resolveAgentPlugin(props.task.agentType);
  const Workspace = plugin?.Workspace;

  if (!Workspace) {
    return (
      <main
        data-testid="empty-thread-state"
        className="flex-1 min-w-0 flex items-center justify-center bg-white dark:bg-[#1C1C1B] text-[13px] text-[#989892] dark:text-[#76766F]"
      >
        {t("工作区插件不可用", "Workspace plugin unavailable")}
      </main>
    );
  }

  return <Workspace {...props} sharedComponents={SHARED_COMPONENTS} />;
}
