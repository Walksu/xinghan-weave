import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../services/i18n";
import type { AgentComposerMeta, ApprovalItem } from "../../types/weave";
import { EmptyThreadState, TaskWorkspaceHeader } from "../shared";
import type { AgentWorkspaceProps } from "../types";
import { weaveMessagesToOpenHandsEvents } from "./adapters/messageToOpenHandsEvents";
import { ChatStatusIndicator } from "./components/ChatStatusIndicator";
import { ErrorMessageBanner } from "./components/ErrorMessageBanner";
import { InteractiveChatBox } from "./components/InteractiveChatBox";
import { Messages } from "./components/Messages";
import { shouldRenderEvent } from "./logic/eventContentHelpers";

/**
 * Full-featured OpenHands Coder workspace (`agentType === "openhands_coder"`).
 *
 * Strictly headless: zero external OpenHands web UI links.
 * Strictly persisted-messages-only: renders only `weave_messages` via
 * `weaveMessagesToOpenHandsEvents` without legacy phase synthesis.
 */
export function OpenHandsCoderWorkspace({
  task,
  messages,
  isLoadingMessages,
  approvals,
  members,
  currentUser,
  kernelStatus,
  activeLlmModel,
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottomRef = useRef(true);
  const [dismissedBannerKey, setDismissedBannerKey] = useState<string | null>(
    null,
  );

  const approvalById = useMemo(() => {
    const map = new Map<string, ApprovalItem>();
    for (const approval of approvals) {
      map.set(approval.id, approval);
    }
    return map;
  }, [approvals]);

  const { allEvents, uiEvents, attributionByEventId } = useMemo(
    () => weaveMessagesToOpenHandsEvents(messages, members),
    [messages, members],
  );

  const visibleUiEvents = useMemo(
    () => uiEvents.filter(shouldRenderEvent),
    [uiEvents],
  );

  const execState = task.executionState?.trim().toLowerCase() ?? "";
  const isNonRunningState =
    execState === "paused" ||
    execState === "needs_intervention" ||
    execState === "awaiting_review" ||
    execState === "awaiting_intake" ||
    execState === "completed" ||
    execState === "error" ||
    execState === "failed" ||
    execState === "stuck";
  const isAgentRunning =
    !isNonRunningState &&
    (Boolean(kernelStatus?.activeTaskIds?.includes(task.id)) ||
      execState === "running" ||
      execState === "working" ||
      execState === "loading" ||
      execState === "init");
  const showLiveStatusIndicator =
    Boolean(kernelStatus?.engineStarting) ||
    isAgentRunning ||
    execState === "queued";

  // Derive top error/intervention banner strictly from kernelStatus & messages
  const latestSystemError = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (msg.role !== "system") continue;
      const meta = msg.metadata ?? {};
      if (
        meta.level === "error" ||
        meta.kind === "error" ||
        meta.eventKind === "AgentErrorEvent"
      ) {
        return msg;
      }
    }
    return undefined;
  }, [messages]);

  const bannerInfo = useMemo(() => {
    if (kernelStatus?.lastError) {
      return {
        key: `${task.id}:kernel:${kernelStatus.lastError}`,
        message: kernelStatus.lastError,
        code: !kernelStatus.kernelOnline ? "KERNEL_OFFLINE" : undefined,
        variant: "error" as const,
        timestamp: undefined,
      };
    }

    if (
      execState === "needs_intervention" ||
      execState === "error" ||
      execState === "failed" ||
      execState === "stuck"
    ) {
      const fallbackMessage = t(
        "当前执行任务需要人工介入或发生了运行异常，请查看下方消息记录后继续处理。",
        "Execution requires human intervention or encountered an error. Review the thread below before continuing.",
      );
      const msgText = latestSystemError?.content?.trim() || fallbackMessage;
      const code =
        typeof latestSystemError?.metadata?.code === "string"
          ? latestSystemError.metadata.code
          : undefined;
      return {
        key: `${task.id}:${execState}:${latestSystemError?.id ?? msgText}`,
        message: msgText,
        code,
        variant:
          execState === "needs_intervention"
            ? ("warning" as const)
            : ("error" as const),
        timestamp: latestSystemError?.time,
      };
    }

    return null;
  }, [execState, kernelStatus?.kernelOnline, kernelStatus?.lastError, latestSystemError, t, task.id]);

  useEffect(() => {
    stickBottomRef.current = true;
    setDismissedBannerKey(null);
  }, [task.id]);

  const lastMessageContent = messages[messages.length - 1]?.content;
  const lastUiEvent = visibleUiEvents[visibleUiEvents.length - 1];

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [
    task.id,
    messages.length,
    visibleUiEvents.length,
    lastMessageContent,
    lastUiEvent,
  ]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickBottomRef.current = distance < 80;
  }, []);

  const handleSubmit = useCallback(
    (text: string, model: string, meta?: AgentComposerMeta) => {
      stickBottomRef.current = true;
      return onSendComposer(text, model, meta);
    },
    [onSendComposer],
  );

  const EmptyStateComp = sharedComponents?.EmptyThreadState ?? EmptyThreadState;
  const showBanner = bannerInfo && bannerInfo.key !== dismissedBannerKey;

  return (
    <main
      data-testid="openhands-coder-workspace"
      className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#1C1C1B] overflow-hidden"
    >
      <TaskWorkspaceHeader
        task={task}
        members={members}
        currentUser={currentUser}
        kernelStatus={kernelStatus}
        supportsCodingControls={true}
        onPauseTask={onPauseTask}
        onResumeTask={onResumeTask}
        onInterruptTask={onInterruptTask}
        onUpdateVisibility={onUpdateVisibility}
        onDeleteTask={onDeleteTask}
      />

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="custom-scrollbar flex-1 overflow-y-auto px-[clamp(16px,4vw,48px)] py-5"
      >
        <div className="w-full max-w-[920px] mx-auto flex flex-col gap-3">
          {(task.repoPath || task.ohConversationId) && (
            <div
              data-testid="coder-metadata-strip"
              className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-[#686864] dark:text-[#A4A49D] bg-[#FAFAF9] dark:bg-[#20201E] border border-[#E8E8E5] dark:border-[#2E2E2A] rounded-lg px-3 py-1.5"
            >
              {task.repoPath && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892] dark:text-[#76766F]">
                    {t("目标仓库：", "Repo: ")}
                  </span>
                  <span className="font-mono-code text-[#141413] dark:text-[#F1F1EE]">
                    {task.repoPath}
                  </span>
                </div>
              )}
              {task.ohConversationId && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892] dark:text-[#76766F]">
                    {t("会话：", "Conv: ")}
                  </span>
                  <span className="font-mono-code text-[#141413] dark:text-[#F1F1EE]">
                    {task.ohConversationId}
                  </span>
                </div>
              )}
            </div>
          )}

          {showBanner && (
            <ErrorMessageBanner
              message={bannerInfo.message}
              code={bannerInfo.code}
              variant={bannerInfo.variant}
              timestamp={bannerInfo.timestamp}
              onDismiss={() => setDismissedBannerKey(bannerInfo.key)}
              onRetry={
                kernelStatus?.kernelOnline && execState === "paused"
                  ? () => onResumeTask(task.id)
                  : undefined
              }
              retryLabel={t("继续执行", "Resume")}
            />
          )}

          {isLoadingMessages && messages.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#989892] dark:text-[#76766F]">
              {t("正在加载对话记录...", "Loading conversation...")}
            </div>
          ) : visibleUiEvents.length === 0 ? (
            <EmptyStateComp />
          ) : (
            <div className="flex flex-col gap-2">
              <Messages
                taskId={task.id}
                messages={visibleUiEvents}
                allEvents={allEvents}
                isAgentRunning={isAgentRunning}
                attributionByEventId={attributionByEventId}
                approvalById={approvalById}
                currentUserId={currentUser.id}
                onApproveApproval={onApproveApproval}
                onRejectApproval={onRejectApproval}
                sharedComponents={sharedComponents}
              />
            </div>
          )}
        </div>
      </div>

      {showLiveStatusIndicator && (
        <div className="shrink-0 px-[clamp(16px,4vw,48px)] pb-1.5 bg-white dark:bg-[#1C1C1B]">
          <div className="w-full max-w-[920px] mx-auto">
            <ChatStatusIndicator task={task} kernelStatus={kernelStatus} />
          </div>
        </div>
      )}

      <InteractiveChatBox
        task={task}
        activeLlmModel={activeLlmModel}
        kernelStatus={kernelStatus}
        currentUser={currentUser}
        onSubmit={handleSubmit}
        onPauseTask={onPauseTask}
        onResumeTask={onResumeTask}
        onInterruptTask={onInterruptTask}
      />
    </main>
  );
}
