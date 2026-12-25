import { useEffect, useMemo, useRef, useState } from "react";
import { Users } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { Member } from "../../types/weave";
import {
  EmptyThreadState,
  InlineApprovalCard,
  InlineDiffCard,
  MemberBubble,
  SharedComposerShell,
  TaskWorkspaceHeader,
  ToolEventRow,
} from "../shared";
import type { AgentWorkspaceProps } from "../types";

/**
 * Pure human / non-coding collaboration workspace (`agentType === "manual"`).
 * Zero coding controls: no model pill, no repoPath/ohConversationId bar,
 * no Pause/Resume/Stop kernel controls, and no sandbox file/image uploaders.
 * Renders strictly persisted weave_messages (never synthesizes phase rows).
 */
export function ManualWorkspace({
  task,
  messages,
  isLoadingMessages,
  approvals,
  members,
  currentUser,
  kernelStatus,
  sharedComponents,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onUpdateVisibility,
  onDeleteTask,
  onApproveApproval,
  onRejectApproval,
  onSendComposer,
}: AgentWorkspaceProps) {
  const { t } = useI18n();
  const [composerText, setComposerText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottomRef = useRef(true);

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const approvalById = useMemo(
    () => Object.fromEntries(approvals.map((a) => [a.id, a])),
    [approvals],
  );

  useEffect(() => {
    stickBottomRef.current = true;
  }, [task.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [task.id, messages.length]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickBottomRef.current = distance < 80;
  };

  const handleSubmit = async () => {
    const trimmed = composerText.trim();
    if (!trimmed) return;
    stickBottomRef.current = true;
    try {
      await onSendComposer(trimmed, "manual");
      setComposerText("");
    } catch {
      /* toast/error handled by caller; keep draft intact */
    }
  };

  const ChatMessageComp = sharedComponents?.ChatMessage ?? MemberBubble;
  const ToolRowComp = sharedComponents?.ToolEventRow ?? ToolEventRow;
  const DiffCardComp = sharedComponents?.InlineDiffCard ?? InlineDiffCard;
  const ApprovalCardComp =
    sharedComponents?.InlineApprovalCard ?? InlineApprovalCard;
  const EmptyStateComp = sharedComponents?.EmptyThreadState ?? EmptyThreadState;

  return (
    <main
      data-testid="manual-workspace"
      className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#22272e] overflow-hidden"
    >
      <TaskWorkspaceHeader
        task={task}
        members={members}
        currentUser={currentUser}
        kernelStatus={kernelStatus}
        supportsCodingControls={false}
        onPauseTask={onPauseTask}
        onResumeTask={onResumeTask}
        onInterruptTask={onInterruptTask}
        onUpdateVisibility={onUpdateVisibility}
        onDeleteTask={onDeleteTask}
      />

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-[clamp(16px,4vw,48px)] py-5"
      >
        <div className="w-full max-w-[920px] mx-auto space-y-4">
          {isLoadingMessages && messages.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#989892] dark:text-[#768390]">
              {t("正在加载对话记录...", "Loading conversation...")}
            </div>
          ) : messages.length === 0 ? (
            <EmptyStateComp />
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => {
                if (msg.role === "approval") {
                  const apprId =
                    typeof msg.metadata?.approvalId === "string"
                      ? msg.metadata.approvalId
                      : "";
                  return (
                    <ApprovalCardComp
                      key={msg.id}
                      message={msg}
                      approval={apprId ? approvalById[apprId] : undefined}
                      currentUserId={currentUser.id}
                      onApprove={onApproveApproval}
                      onReject={onRejectApproval}
                    />
                  );
                }
                if (msg.role === "diff") {
                  return <DiffCardComp key={msg.id} message={msg} />;
                }
                if (msg.role === "tool") {
                  return <ToolRowComp key={msg.id} message={msg} />;
                }
                const senderMember: Member | undefined = msg.senderId
                  ? memberMap[msg.senderId]
                  : members.find((m) => m.name === msg.senderName);
                return (
                  <ChatMessageComp
                    key={msg.id}
                    message={msg}
                    senderMember={senderMember}
                    isCurrentUser={
                      Boolean(msg.senderId) && msg.senderId === currentUser.id
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      <SharedComposerShell
        value={composerText}
        onChange={setComposerText}
        onSubmit={handleSubmit}
        placeholder={
          currentUser.id === "__guest__"
            ? t(
                "请先登录万寰 / 星瀚账号，或输入协作说明...",
                "Sign in first, or type collaboration notes...",
              )
            : t(
                `以「${currentUser.name} · ${currentUser.role}」身份发送协作消息或审批说明...`,
                `Send collaboration message as ${currentUser.name} · ${currentUser.role}...`,
              )
        }
        submitTitle={t("发送消息", "Send message")}
        leftSlot={
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#686864] dark:text-[#909dab] bg-[#F7F7F5] dark:bg-[#2d333b] border border-[#E8E8E5] dark:border-[#373e47] rounded-full px-2.5 py-1">
            <Users className="w-3 h-3 shrink-0" />
            <span>{t("仅人工协作", "Manual")}</span>
          </span>
        }
      />
    </main>
  );
}
