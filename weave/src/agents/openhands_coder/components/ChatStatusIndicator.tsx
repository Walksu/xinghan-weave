import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "../../../services/i18n";
import type { KernelStatus } from "../../../services/kernelClient";
import type { WeaveTask } from "../../../types/weave";
import { cn } from "../utils/cn";

export interface ChatStatusIndicatorProps {
  task?: Pick<WeaveTask, "id" | "status" | "executionState"> | null;
  kernelStatus?: KernelStatus | null;
  /** Optional explicit label override (useful for custom states or tests). */
  status?: string;
  /** Optional explicit CSS color override for the animated status dot. */
  statusColor?: string;
  className?: string;
}

interface ResolvedStatusDisplay {
  label: string;
  color: string;
  pulse: boolean;
}

function resolveStatusDisplay(
  task: Pick<WeaveTask, "id" | "status" | "executionState"> | null | undefined,
  kernelStatus: KernelStatus | null | undefined,
  t: (zh: string, en: string) => string,
): ResolvedStatusDisplay {
  if (
    kernelStatus?.lastError &&
    task?.status === "running" &&
    !kernelStatus.engineRunning
  ) {
    return {
      label: t("内核异常", "Kernel error"),
      color: "var(--oh-status-error, #B42318)",
      pulse: false,
    };
  }

  if (kernelStatus?.engineStarting) {
    return {
      label: t("正在启动执行引擎…", "Starting execution engine..."),
      color: "#D97706",
      pulse: true,
    };
  }

  const execState = task?.executionState?.trim().toLowerCase() ?? "";

  if (execState === "awaiting_intake") {
    return {
      label: t("待立项审批", "Awaiting intake"),
      color: "#D97706",
      pulse: true,
    };
  }

  if (execState === "queued") {
    if (kernelStatus && !kernelStatus.kernelOnline) {
      return {
        label: t("等待本地内核上线…", "Waiting for local kernel..."),
        color: "#989892",
        pulse: true,
      };
    }
    return {
      label: t("队列等待中…", "Queued · Waiting for worker..."),
      color: "#2563EB",
      pulse: true,
    };
  }

  if (
    execState === "running" ||
    execState === "working" ||
    execState === "loading" ||
    execState === "init"
  ) {
    return {
      label: t("Agent 正在执行…", "Agent is running..."),
      color: "var(--oh-status-success, #15803D)",
      pulse: true,
    };
  }

  if (execState === "paused") {
    return {
      label: t("已暂停", "Paused"),
      color: "#D97706",
      pulse: false,
    };
  }

  if (execState === "needs_intervention") {
    return {
      label: t("需人工介入", "Needs intervention"),
      color: "var(--oh-status-error, #B42318)",
      pulse: false,
    };
  }

  if (execState === "awaiting_review") {
    return {
      label: t("待终审放行", "Awaiting review"),
      color: "#7C3AED",
      pulse: true,
    };
  }

  if (
    execState === "waiting_for_confirmation" ||
    execState === "needs_approval"
  ) {
    return {
      label: t("等待人工审批", "Waiting for approval"),
      color: "#D97706",
      pulse: true,
    };
  }

  if (execState === "stuck" || execState === "error" || execState === "failed") {
    return {
      label: t("执行出错", "Execution error"),
      color: "var(--oh-status-error, #B42318)",
      pulse: false,
    };
  }

  if (
    execState === "finished" ||
    execState === "completed" ||
    execState === "stopped" ||
    execState === "idle"
  ) {
    if (task?.status === "completed") {
      return {
        label: t("任务已完成", "Completed"),
        color: "var(--oh-status-success, #15803D)",
        pulse: false,
      };
    }
    if (task?.status === "needs_approval") {
      return {
        label: t("等待人工审批", "Waiting for approval"),
        color: "#D97706",
        pulse: true,
      };
    }
    return {
      label: t("空闲 · 等待指令", "Idle · Ready"),
      color: "#686864",
      pulse: false,
    };
  }

  // Fallback to task.status + kernelStatus.activeTaskIds
  if (task?.status === "needs_approval") {
    return {
      label: t("等待人工审批", "Waiting for approval"),
      color: "#D97706",
      pulse: true,
    };
  }

  if (task?.status === "completed") {
    return {
      label: t("任务已完成", "Completed"),
      color: "var(--oh-status-success, #15803D)",
      pulse: false,
    };
  }

  if (task?.status === "running") {
    const isKernelActive =
      Boolean(kernelStatus?.activeTaskIds?.includes(task.id));
    if (isKernelActive) {
      return {
        label: t("Agent 正在执行…", "Agent is running..."),
        color: "var(--oh-status-success, #15803D)",
        pulse: true,
      };
    }
    if (kernelStatus && !kernelStatus.kernelOnline) {
      return {
        label: t("等待本地内核上线…", "Waiting for local kernel..."),
        color: "#989892",
        pulse: true,
      };
    }
    return {
      label: t("队列等待中…", "Queued · Waiting for worker..."),
      color: "#2563EB",
      pulse: true,
    };
  }

  return {
    label: t("空闲 · 等待指令", "Idle · Ready"),
    color: "#686864",
    pulse: false,
  };
}

export function ChatStatusIndicator({
  task,
  kernelStatus,
  status: statusOverride,
  statusColor: statusColorOverride,
  className,
}: ChatStatusIndicatorProps) {
  const { t } = useI18n();
  const resolved = resolveStatusDisplay(task, kernelStatus, t);
  const label = statusOverride ?? resolved.label;
  const color = statusColorOverride ?? resolved.color;
  const shouldPulse = statusOverride ? true : resolved.pulse;

  return (
    <div
      data-testid="chat-status-indicator"
      role="status"
      aria-live="polite"
      className={cn(
        "w-fit max-w-full rounded-pill px-2 py-1 bg-[#F4F4F2] dark:bg-[#2d333b] border border-[#E8E8E5] dark:border-[#373e47] text-[#141413] dark:text-[#cdd9e5] flex items-center gap-1.5",
        className,
      )}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={`status-${label}-${color}`}
          className="flex items-center gap-1.5"
          initial={{ opacity: 0, y: -2 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 2 }}
          transition={{ duration: 0.2 }}
        >
          <div
            className={cn(
              "flex-shrink-0 flex items-center justify-center",
              shouldPulse && "animate-chat-status-pulse",
            )}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              style={{ color }}
            >
              <circle cx="12" cy="12" r="5" fill="currentColor" />
            </svg>
          </div>

          <span className="pr-1 font-normal text-2xs leading-4 normal-case break-words whitespace-normal text-[#3F3F3C] dark:text-[#adbac7]">
            {label}
          </span>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default ChatStatusIndicator;
