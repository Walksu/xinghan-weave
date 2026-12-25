import { useMemo } from "react";
import { Pause, Play, Square, Trash2 } from "lucide-react";
import { AvatarStack, MemberAvatar } from "../../components/ui/MemberAvatar";
import { StatusPill } from "../../components/ui/StatusPill";
import { VisibilityBadge } from "../../components/ui/VisibilityBadge";
import { useI18n } from "../../services/i18n";
import type { KernelStatus } from "../../services/kernelClient";
import type { Member, TaskVisibility, WeaveTask } from "../../types/weave";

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
    cls: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE] dark:bg-[rgba(109,40,217,0.16)] dark:text-[#C4B5FD] dark:border-[rgba(167,139,250,0.3)]",
  },
  completed: {
    zh: "已完成",
    en: "Completed",
    cls: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
  },
};

export interface TaskWorkspaceHeaderProps {
  task: WeaveTask;
  members: Member[];
  currentUser: Member;
  kernelStatus: KernelStatus | null;
  supportsCodingControls: boolean;
  onPauseTask: (taskId: string) => void;
  onResumeTask: (taskId: string) => void;
  onInterruptTask: (taskId: string) => void;
  onUpdateVisibility: (taskId: string, visibility: TaskVisibility) => void;
  onDeleteTask: (taskId: string) => void;
}

export function TaskWorkspaceHeader({
  task,
  members,
  currentUser,
  kernelStatus,
  supportsCodingControls,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onUpdateVisibility,
  onDeleteTask,
}: TaskWorkspaceHeaderProps) {
  const { t } = useI18n();

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const assignee = memberMap[task.assigneeId];
  const collaborators = useMemo(
    () =>
      task.collaboratorIds
        .map((id) => memberMap[id])
        .filter(Boolean) as Member[],
    [memberMap, task.collaboratorIds],
  );

  const execMeta =
    supportsCodingControls && task.executionState
      ? EXECUTION_STATE_META[task.executionState] ?? {
          zh: task.executionState,
          en: task.executionState,
          cls: "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]",
        }
      : null;

  const showKernelControls =
    supportsCodingControls &&
    Boolean(kernelStatus?.kernelOnline) &&
    (Boolean(kernelStatus?.activeTaskIds.includes(task.id)) ||
      task.executionState === "running" ||
      task.executionState === "paused");

  return (
    <header
      data-testid="task-workspace-header"
      className="h-14 shrink-0 border-b border-[#E8E8E5] dark:border-[#2E2E2A] bg-white dark:bg-[#1C1C1B] px-[clamp(16px,3.5vw,40px)] flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <h1 className="text-[15px] font-semibold text-[#141413] dark:text-[#F1F1EE] truncate">
          {task.title}
        </h1>
        <StatusPill status={task.status} />
        {execMeta && (
          <span
            data-testid="execution-state-pill"
            className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${execMeta.cls}`}
            title={`executionState: ${task.executionState}`}
          >
            {t(execMeta.zh, execMeta.en)}
          </span>
        )}
        <span className="sm:hidden">
          <VisibilityBadge visibility={task.visibility} />
        </span>
        <select
          aria-label={t("可见范围", "Visibility")}
          value={task.visibility}
          onChange={(e) =>
            onUpdateVisibility(task.id, e.target.value as TaskVisibility)
          }
          className="hidden sm:inline-block rounded-full border border-[#E5E5E1] dark:border-[#3F3F3A] bg-[#F7F7F5] dark:bg-[#262624] px-2.5 py-0.5 text-[11px] text-[#3F3F3C] dark:text-[#D2D2CC] focus:outline-none focus:border-[#141413] dark:focus:border-[#9A9A92] cursor-pointer"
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
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[#686864] dark:text-[#A4A49D] bg-[#F7F7F5] dark:bg-[#262624] border border-[#E8E8E5] dark:border-[#2E2E2A] rounded-full pl-0.5 pr-2.5 py-0.5">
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
            className="p-1.5 rounded-lg text-[#989892] hover:text-[#B42318] hover:bg-[#FEF2F2] dark:hover:text-[#FCA5A5] dark:hover:bg-[rgba(239,68,68,0.16)] transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        {showKernelControls && (
          <div
            data-testid="kernel-controls"
            className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E1] dark:border-[#3F3F3A] bg-[#F7F7F5] dark:bg-[#262624] px-1.5 py-0.5"
          >
            {task.executionState === "paused" ? (
              <button
                type="button"
                onClick={() => onResumeTask(task.id)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#15803D] dark:text-[#86EFAC] hover:bg-white dark:hover:bg-[#2C2C29] transition"
                title={t("继续执行", "Resume")}
              >
                <Play className="w-3 h-3" />
                <span>{t("继续", "Resume")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onPauseTask(task.id)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B45309] dark:text-[#FCD34D] hover:bg-white dark:hover:bg-[#2C2C29] transition"
                title={t("暂停执行", "Pause")}
              >
                <Pause className="w-3 h-3" />
                <span>{t("暂停", "Pause")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onInterruptTask(task.id)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B42318] dark:text-[#FCA5A5] hover:bg-white dark:hover:bg-[#2C2C29] transition"
              title={t("终止执行", "Stop")}
            >
              <Square className="w-3 h-3" />
              <span>{t("终止", "Stop")}</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
