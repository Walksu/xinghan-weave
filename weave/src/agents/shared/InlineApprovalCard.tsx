import { useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { ApprovalItem, WeaveMessage } from "../../types/weave";

export interface InlineApprovalCardProps {
  message: WeaveMessage;
  approval?: ApprovalItem;
  currentUserId: string;
  onApprove: (approvalId: string) => void;
  onReject: (approvalId: string, note: string) => void;
}

export function InlineApprovalCard({
  message,
  approval,
  currentUserId,
  onApprove,
  onReject,
}: InlineApprovalCardProps) {
  const { t } = useI18n();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");

  const meta = message.metadata ?? {};
  const approvalId =
    approval?.id || (typeof meta.approvalId === "string" ? meta.approvalId : "");
  const status =
    approval?.status ||
    (typeof meta.status === "string" ? meta.status : "pending");
  const gateType =
    approval?.gateType ||
    (typeof meta.gateType === "string" ? meta.gateType : "intake");
  const title =
    approval?.title ||
    (typeof meta.title === "string" ? meta.title : message.senderName);
  const approverId =
    approval?.approverId ||
    (typeof meta.approverId === "string" ? meta.approverId : "");
  const evidence =
    approval?.evidence ??
    (Array.isArray(meta.evidence) ? (meta.evidence as string[]) : []);
  const decisionNote =
    approval?.decisionNote ??
    (typeof meta.decisionNote === "string" ? meta.decisionNote : null);

  const canAct =
    status === "pending" && Boolean(approvalId) && approverId === currentUserId;

  const badge =
    status === "approved"
      ? {
          text: t("已批准", "Approved"),
          cls: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
        }
      : status === "rejected"
        ? {
            text: t("已打回", "Rejected"),
            cls: "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]",
          }
        : {
            text:
              gateType === "final"
                ? t("待终审审批", "Final Approval Pending")
                : t("待立项审批", "Intake Approval Pending"),
            cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
          };

  return (
    <div
      data-testid="inline-approval-card"
      className="codex-card p-4 bg-[#FAFAF9] dark:bg-[#20201E] space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-[#141413] dark:text-[#F1F1EE] shrink-0" />
          <span className="text-[13px] font-semibold text-[#141413] dark:text-[#F1F1EE] truncate">
            {title}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${badge.cls}`}
          >
            {badge.text}
          </span>
          <span className="font-mono-code text-[11px] text-[#989892] dark:text-[#76766F]">
            {message.time}
          </span>
        </div>
      </div>

      {message.content && (
        <p className="text-[12.5px] text-[#3F3F3C] dark:text-[#D2D2CC] leading-relaxed m-0">
          {message.content}
        </p>
      )}

      {evidence.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {evidence.map((ev, i) => (
            <span
              key={i}
              className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#262624] border border-[#E5E5E1] dark:border-[#3F3F3A] text-[#686864] dark:text-[#A4A49D]"
            >
              {ev}
            </span>
          ))}
        </div>
      )}

      {decisionNote && (
        <div className="text-[12px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#262624] border border-[#E8E8E5] dark:border-[#2E2E2A] text-[#3F3F3C] dark:text-[#D2D2CC]">
          <span className="text-[#989892] dark:text-[#76766F]">
            {t("审批批注：", "Note: ")}
          </span>
          {decisionNote}
        </div>
      )}

      {canAct && !rejecting && (
        <div className="pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onApprove(approvalId)}
            className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t("批准放行", "Approve")}</span>
          </button>
          <button
            type="button"
            onClick={() => setRejecting(true)}
            className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t("打回修订", "Request Changes")}</span>
          </button>
        </div>
      )}

      {canAct && rejecting && (
        <div className="pt-1 space-y-2">
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t(
              "请输入打回原因或修订意见...",
              "Enter feedback for rework...",
            )}
            className="w-full rounded-lg border border-[#DFDFDB] dark:border-[#3F3F3A] bg-white dark:bg-[#262624] px-3 py-2 text-[12.5px] text-[#141413] dark:text-[#F1F1EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#9A9A92]"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onReject(approvalId, note);
                setRejecting(false);
                setNote("");
              }}
              className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium"
            >
              {t("确认打回", "Confirm Reject")}
            </button>
            <button
              type="button"
              onClick={() => {
                setRejecting(false);
                setNote("");
              }}
              className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px]"
            >
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
