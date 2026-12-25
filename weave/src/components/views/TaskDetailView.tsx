import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Cpu,
  MessageSquareText,
  Pause,
  Play,
  Square,
  Trash2,
} from "lucide-react";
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
import { AvatarStack, MemberAvatar } from "../ui/MemberAvatar";
import { StatusPill } from "../ui/StatusPill";

interface TaskDetailViewProps {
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
  onSendComposer: (text: string, model: string) => void;
}

const EXECUTION_STATE_META: Record<
  string,
  { zh: string; en: string; cls: string }
> = {
  awaiting_intake: {
    zh: "待立项审批",
    en: "Awaiting intake",
    cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  },
  idle: {
    zh: "待命",
    en: "Idle",
    cls: "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]",
  },
  queued: {
    zh: "已入队",
    en: "Queued",
    cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  },
  running: {
    zh: "内核执行中",
    en: "Kernel running",
    cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]",
  },
  paused: {
    zh: "已暂停",
    en: "Paused",
    cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  },
  needs_intervention: {
    zh: "需人工介入",
    en: "Needs intervention",
    cls: "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]",
  },
  awaiting_review: {
    zh: "待终审放行",
    en: "Awaiting review",
    cls: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]",
  },
  completed: {
    zh: "已完成",
    en: "Completed",
    cls: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
  },
};

export function TaskDetailView({
  task,
  messages,
  isLoadingMessages,
  approvals,
  members,
  currentUser,
  kernelStatus,
  activeLlmModel,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onUpdateVisibility,
  onDeleteTask,
  onApproveApproval,
  onRejectApproval,
  onSendComposer,
}: TaskDetailViewProps) {
  const [composerText, setComposerText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottomRef = useRef(true);
  const { t } = useI18n();
  const effectiveModel = kernelStatus?.llmModel || activeLlmModel || "auto";

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const approvalById = useMemo(
    () => Object.fromEntries(approvals.map((a) => [a.id, a])),
    [approvals],
  );

  const assignee = memberMap[task.assigneeId];
  const collaborators = task.collaboratorIds
    .map((id) => memberMap[id])
    .filter(Boolean) as Member[];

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composerText.trim()) return;
    stickBottomRef.current = true;
    onSendComposer(composerText, effectiveModel);
    setComposerText("");
  };

  const execMeta = task.executionState
    ? EXECUTION_STATE_META[task.executionState] ?? {
        zh: task.executionState,
        en: task.executionState,
        cls: "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]",
      }
    : null;

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
      {/* Header */}
      <div className="h-14 shrink-0 border-b border-[#E8E8E5] px-[clamp(16px,3.5vw,40px)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[15px] font-semibold text-[#141413] truncate">
            {task.title}
          </h1>
          <StatusPill status={task.status} />
          {execMeta && (
            <span
              className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${execMeta.cls}`}
              title={`executionState: ${task.executionState}`}
            >
              {t(execMeta.zh, execMeta.en)}
            </span>
          )}
          <select
            aria-label="可见范围"
            value={task.visibility}
            onChange={(e) =>
              onUpdateVisibility(task.id, e.target.value as TaskVisibility)
            }
            className="hidden sm:inline-block rounded-full border border-[#E5E5E1] bg-[#F7F7F5] px-2.5 py-0.5 text-[11px] text-[#3F3F3C] focus:outline-none focus:border-[#141413] cursor-pointer"
          >
            <option value="cross_dept">{t("跨部门", "Cross-Dept")}</option>
            <option value="dept">{t("部门共享", "Dept")}</option>
            <option value="private">{t("仅自己", "Private")}</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {collaborators.length > 0 && (
            <div className="hidden md:flex items-center">
              <AvatarStack members={collaborators} size="md" max={4} />
            </div>
          )}
          {assignee && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[#686864] bg-[#F7F7F5] border border-[#E8E8E5] rounded-full pl-0.5 pr-2.5 py-0.5">
              <MemberAvatar member={assignee} size="xs" />
              <span>{t(`负责人：${assignee.name}`, `Owner: ${assignee.name}`)}</span>
            </span>
          )}
          {task.creatorId === currentUser.id && (
            <button
              type="button"
              onClick={() => onDeleteTask(task.id)}
              title={t("删除任务", "Delete task")}
              aria-label={t("删除任务", "Delete task")}
              className="p-1.5 rounded-lg text-[#989892] hover:text-[#B42318] hover:bg-[#FEF2F2] transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {kernelStatus?.kernelOnline &&
            (kernelStatus.activeTaskIds.includes(task.id) ||
              (task.agentType === "openhands_coder" &&
                (task.executionState === "running" ||
                  task.executionState === "paused"))) && (
              <div className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E1] bg-[#F7F7F5] px-1.5 py-0.5">
                {task.executionState === "paused" ? (
                  <button
                    type="button"
                    onClick={() => onResumeTask(task.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#15803D] hover:bg-white transition"
                    title={t("继续执行", "Resume")}
                  >
                    <Play className="w-3 h-3" />
                    <span>{t("继续", "Resume")}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPauseTask(task.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B45309] hover:bg-white transition"
                    title={t("暂停执行", "Pause")}
                  >
                    <Pause className="w-3 h-3" />
                    <span>{t("暂停", "Pause")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onInterruptTask(task.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B42318] hover:bg-white transition"
                  title={t("终止执行", "Stop")}
                >
                  <Square className="w-3 h-3" />
                  <span>{t("终止", "Stop")}</span>
                </button>
              </div>
            )}
        </div>
      </div>

      {/* Scrollable Conversation Thread (renders ONLY weave_messages) */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-[clamp(16px,4vw,48px)] py-5"
      >
        <div className="w-full max-w-[920px] mx-auto space-y-4">
          {(task.repoPath || task.ohConversationId) && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-[#686864] bg-[#FAFAF9] border border-[#E8E8E5] rounded-lg px-3 py-1.5">
              {task.repoPath && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892]">{t("目标仓库：", "Repo: ")}</span>
                  <span className="font-mono-code text-[#141413]">{task.repoPath}</span>
                </div>
              )}
              {task.ohConversationId && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892]">{t("会话：", "Conv: ")}</span>
                  <span className="font-mono-code text-[#141413]">
                    {task.ohConversationId}
                  </span>
                </div>
              )}
            </div>
          )}

          {isLoadingMessages && messages.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-[#989892]">
              {t("正在加载对话记录...", "Loading conversation...")}
            </div>
          ) : messages.length === 0 ? (
            <div
              data-testid="empty-thread-state"
              className="py-16 flex flex-col items-center justify-center text-center gap-2 text-[#989892]"
            >
              <div className="w-10 h-10 rounded-full bg-[#F4F4F2] border border-[#E8E8E5] flex items-center justify-center">
                <MessageSquareText className="w-5 h-5 text-[#686864]" />
              </div>
              <div className="text-[13.5px] font-medium text-[#3F3F3C]">
                {t("暂无对话消息记录", "No conversation messages yet")}
              </div>
              <p className="text-[12px] max-w-md m-0">
                {t(
                  "此任务尚未产生持久化对话消息。您可以在下方输入框发送补充要求或纠偏指令开始对话。",
                  "No persisted messages exist for this task yet. Send a message below to start the thread.",
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => {
                if (msg.role === "tool") {
                  return <ToolEventRow key={msg.id} message={msg} />;
                }
                if (msg.role === "diff") {
                  return <InlineDiffCard key={msg.id} message={msg} />;
                }
                if (msg.role === "approval") {
                  const apprId =
                    typeof msg.metadata?.approvalId === "string"
                      ? msg.metadata.approvalId
                      : "";
                  return (
                    <InlineApprovalCard
                      key={msg.id}
                      message={msg}
                      approval={apprId ? approvalById[apprId] : undefined}
                      currentUserId={currentUser.id}
                      onApprove={onApproveApproval}
                      onReject={onRejectApproval}
                    />
                  );
                }
                const senderMember = msg.senderId
                  ? memberMap[msg.senderId]
                  : members.find((m) => m.name === msg.senderName);
                return (
                  <ChatMessage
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

      {/* Bottom Composer */}
      <div className="shrink-0 border-t border-[#E8E8E5] bg-white px-[clamp(16px,4vw,48px)] py-3">
        <form onSubmit={handleSubmit} className="w-full max-w-[920px] mx-auto">
          <div className="rounded-xl border border-[#DFDFDB] bg-white focus-within:border-[#141413] transition-colors p-2.5">
            <textarea
              rows={2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder={
                currentUser.id === "__guest__"
                  ? t(
                      "请先登录万寰 / 星瀚账号，或输入补充要求...",
                      "Sign in first, or type follow-up instructions...",
                    )
                  : t(
                      `以「${currentUser.name} · ${currentUser.role}」身份输入补充要求或纠偏指令...`,
                      `Send follow-up as ${currentUser.name} · ${currentUser.role}...`,
                    )
              }
              className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-[#141413] placeholder-[#989892] focus:outline-none px-1"
            />
            <div className="mt-2 pt-2 border-t border-[#F0F0ED] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {task.agentType === "openhands_coder" && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-mono-code text-[#3F3F3C] bg-[#F7F7F5] border border-[#E5E5E1] rounded-full px-2.5 py-1"
                    title={t(
                      "当前内核配置的编码模型",
                      "Active model configured for weave-kernel",
                    )}
                  >
                    <span>{effectiveModel}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] text-[#686864] bg-[#F7F7F5] border border-[#E8E8E5] rounded-full px-2.5 py-1">
                  <Cpu className="w-3 h-3" />
                  <span>
                    {task.agentType === "openhands_coder"
                      ? t("OpenHands 编码 Agent", "OpenHands Coder")
                      : t("仅人工协作", "Manual")}
                  </span>
                </span>
              </div>
              <button
                type="submit"
                className="codex-btn-primary w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                title={t("发送指令", "Send")}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
