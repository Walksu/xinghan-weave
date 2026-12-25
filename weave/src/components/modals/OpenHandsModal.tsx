import { useEffect, useState } from "react";
import { Activity, AlertCircle, Copy, FileText, Terminal, X } from "lucide-react";
import { copyToClipboard } from "../../services/externalLauncher";
import { useI18n } from "../../services/i18n";
import {
  ensureKernelStarted,
  fetchKernelStatus,
  type KernelConnectionInfo,
  type KernelStatus,
} from "../../services/kernelClient";
import { isTauriRuntime } from "../../services/windowControls";
import type { WeaveTask } from "../../types/weave";
import { Modal } from "../ui/Modal";

interface OpenHandsModalProps {
  open: boolean;
  task: WeaveTask | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
  kernelStatus?: KernelStatus | null;
  kernelError?: string | null;
  kernelConnUrl?: string | null;
  kernelLogPath?: string | null;
}

export function OpenHandsModal({
  open,
  task,
  onClose,
  onNotify,
  kernelStatus: propStatus,
  kernelError: propError,
  kernelConnUrl: propConnUrl,
  kernelLogPath: propLogPath,
}: OpenHandsModalProps) {
  const { t } = useI18n();
  const [liveConn, setLiveConn] = useState<KernelConnectionInfo | null>(null);
  const [liveStatus, setLiveStatus] = useState<KernelStatus | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    let cancelled = false;

    const refresh = async () => {
      try {
        const conn = await ensureKernelStarted();
        if (cancelled) return;
        setLiveConn(conn);
        if (!conn.running || !conn.url) {
          setLiveStatus(null);
          setLiveError(conn.error);
          return;
        }
        const st = await fetchKernelStatus(conn);
        if (cancelled) return;
        setLiveStatus(st);
        setLiveError(st.lastError);
      } catch (err) {
        if (!cancelled) {
          setLiveError(
            err instanceof Error
              ? err.message
              : t("读取内核状态失败", "Failed to read kernel status"),
          );
        }
      }
    };

    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open]);

  const status = liveStatus ?? propStatus ?? null;
  const controlUrl = liveConn?.url ?? propConnUrl ?? null;
  const logPath =
    liveConn?.log_path ?? propLogPath ?? "~/.weave/kernel/weave-kernel.log";
  const displayError =
    status?.lastError ?? liveError ?? liveConn?.error ?? propError ?? null;

  const statusLabel = status?.engineRunning
    ? t("无头引擎运行中", "Engine Running")
    : status?.engineStarting
      ? t("无头引擎启动中", "Engine Starting")
      : status?.kernelOnline
        ? t("内核在线 · 按需拉起", "Kernel Ready (Lazy Start)")
        : displayError
          ? t("内核异常", "Kernel Error")
          : t("未运行", "Offline");

  const statusBadgeClass = status?.engineRunning
    ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
    : status?.engineStarting
      ? "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
      : status?.kernelOnline
        ? "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4] dark:bg-[#0F766E]/15 dark:text-[#5EEAD4] dark:border-[#14B8A6]/30"
        : displayError
          ? "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"
          : "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]";

  const handleCopyLogPath = async () => {
    await copyToClipboard(logPath);
    onNotify(t("已复制内核诊断日志路径", "Kernel log path copied"));
  };

  const handleCopyConvId = async () => {
    if (!task?.ohConversationId) return;
    await copyToClipboard(task.ohConversationId);
    onNotify(t("已复制会话 ID", "Conversation ID copied"));
  };

  return (
    <Modal open={open} maxWidthClass="max-w-lg" onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#141413] text-white flex items-center justify-center">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-[#141413]">
              {t("无头 OpenHands 编码引擎状态", "Headless OpenHands Engine")}
            </h3>
            <p className="text-[12px] text-[#686864]">
              {t(
                "由内置 weave-kernel 静默托管，直连 agent-server 后端",
                "Managed silently by embedded weave-kernel via headless agent-server",
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭", "Close")}
          className="p-1 rounded-md text-[#989892] hover:text-[#141413] hover:bg-[#F4F4F2]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-4 space-y-3 text-[12px] text-[#3F3F3C] leading-relaxed">
        <div className="rounded-lg bg-[#F7F7F5] border border-[#E8E8E5] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#686864]">
              <Activity className="w-3.5 h-3.5" />
              <span>{t("运行状态", "Runtime Status")}</span>
            </span>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusBadgeClass}`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div>
              <span className="text-[#989892]">{t("控制通道：", "Control URL: ")}</span>
              <span className="font-mono-code text-[#141413] break-all">
                {controlUrl ?? "-"}
              </span>
            </div>
            <div>
              <span className="text-[#989892]">
                {t("Agent Server：", "Agent Server: ")}
              </span>
              <span className="font-mono-code text-[#141413] break-all">
                {status?.agentServerUrl ?? t("按需拉起", "On demand")}
              </span>
            </div>
            <div>
              <span className="text-[#989892]">{t("活跃任务数：", "Active tasks: ")}</span>
              <span className="font-mono-code text-[#141413]">
                {status?.activeTaskIds?.length ?? 0}
              </span>
            </div>
            <div>
              <span className="text-[#989892]">{t("SDK 版本：", "SDK version: ")}</span>
              <span className="font-mono-code text-[#141413]">
                {status?.sdkVersion ?? "-"}
              </span>
            </div>
          </div>

          {status && status.activeTaskIds.length > 0 && (
            <div className="pt-1 border-t border-[#E8E8E5] text-[11px]">
              <span className="text-[#989892]">{t("活跃任务 ID：", "Active Task IDs: ")}</span>
              <span className="font-mono-code text-[#141413] break-all">
                {status.activeTaskIds.join(", ")}
              </span>
            </div>
          )}
        </div>

        {task && (
          <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] p-3 space-y-1 text-[11px]">
            <div className="font-medium text-[#141413] truncate">
              {t("当前任务：", "Current Task: ")}
              {task.title}
            </div>
            <div className="text-[#686864]">
              {t("执行状态：", "Execution State: ")}
              <span className="font-mono-code text-[#141413]">
                {task.executionState ?? "idle"}
              </span>
            </div>
            <div className="text-[#686864] break-all">
              {t("会话 ID：", "Conversation ID: ")}
              <span className="font-mono-code text-[#141413]">
                {task.ohConversationId ?? t("尚未分配", "Not assigned yet")}
              </span>
            </div>
            {task.repoPath && (
              <div className="text-[#686864] break-all">
                {t("目标仓库：", "Repository: ")}
                <span className="font-mono-code text-[#141413]">{task.repoPath}</span>
              </div>
            )}
          </div>
        )}

        <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] p-3 flex items-start gap-2 text-[11px]">
          <FileText className="w-3.5 h-3.5 text-[#686864] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-[#989892]">{t("内核诊断日志", "Diagnostic Log")}</div>
            <div className="font-mono-code text-[#141413] break-all mt-0.5">
              {logPath}
            </div>
          </div>
        </div>

        {displayError && (
          <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-[11.5px] text-[#B42318]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="whitespace-pre-wrap break-all">{displayError}</div>
          </div>
        )}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2 flex-wrap">
        <button
          type="button"
          onClick={handleCopyLogPath}
          className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>{t("复制日志路径", "Copy Log Path")}</span>
        </button>
        {task?.ohConversationId && (
          <button
            type="button"
            onClick={handleCopyConvId}
            className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{t("复制会话 ID", "Copy Conversation ID")}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="codex-btn-primary px-3.5 py-1.5 rounded-lg text-[12px] font-medium"
        >
          {t("关闭", "Close")}
        </button>
      </div>
    </Modal>
  );
}
