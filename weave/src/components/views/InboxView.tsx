import { useMemo, useState } from "react";
import { ChevronRight, Inbox } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { ApprovalItem, Member } from "../../types/weave";
import { MemberAvatar } from "../ui/MemberAvatar";

interface InboxViewProps {
  approvals: ApprovalItem[];
  members: Member[];
  currentUserId: string;
  rejectingApprovalId: string | null;
  onInspectTask: (taskId: string) => void;
  onApprove: (id: string) => void;
  onStartReject: (id: string) => void;
  onCancelReject: () => void;
  onConfirmReject: (id: string, note: string) => void;
}

export function InboxView({
  approvals,
  members,
  currentUserId,
  rejectingApprovalId,
  onInspectTask,
  onApprove,
  onStartReject,
  onCancelReject,
  onConfirmReject,
}: InboxViewProps) {
  const [scope, setScope] = useState<"mine" | "all">("all");
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const { t } = useI18n();

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const myPendingCount = useMemo(
    () =>
      approvals.filter(
        (a) => a.status === "pending" && a.approverId === currentUserId,
      ).length,
    [approvals, currentUserId],
  );

  const visibleApprovals = useMemo(() => {
    if (scope === "mine") {
      return approvals.filter((a) => a.approverId === currentUserId);
    }
    return approvals;
  }, [approvals, scope, currentUserId]);

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
      <div className="h-14 shrink-0 border-b border-[#E8E8E5] px-[clamp(16px,3.5vw,40px)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Inbox className="w-4 h-4 text-[#686864]" />
          <h1 className="text-[16px] font-semibold tracking-tight text-[#141413] truncate">
            {t("审批收件箱", "Approvals")}
          </h1>
          <span className="text-[13px] text-[#686864]">
            · {t(`待我拍板 ${myPendingCount} 项`, `${myPendingCount} awaiting me`)}
          </span>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F4F4F2] border border-[#E8E8E5] text-[12px]">
          <button
            type="button"
            onClick={() => setScope("mine")}
            className={`px-2.5 py-1 rounded-md transition ${
              scope === "mine"
                ? "bg-white text-[#141413] font-medium shadow-subtle"
                : "text-[#686864] hover:text-[#141413]"
            }`}
          >
            {t("待我拍板", "Mine")}
          </button>
          <button
            type="button"
            onClick={() => setScope("all")}
            className={`px-2.5 py-1 rounded-md transition ${
              scope === "all"
                ? "bg-white text-[#141413] font-medium shadow-subtle"
                : "text-[#686864] hover:text-[#141413]"
            }`}
          >
            {t("全部审批", "All")}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-[clamp(16px,3.5vw,40px)] py-5">
        <div className="w-full max-w-[1040px] mx-auto space-y-3">
          {visibleApprovals.length === 0 ? (
            <div className="codex-card p-10 text-center text-[13px] text-[#686864]">
              {t("当前账号名下暂无待审批事项", "No pending approvals assigned to you")}
            </div>
          ) : (
            visibleApprovals.map((a) => {
              const isRejecting = rejectingApprovalId === a.id;
              const approver = memberMap[a.approverId];
              const canAct = a.approverId === currentUserId;

              return (
                <div key={a.id} className="codex-card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-medium text-[#686864] bg-[#F4F4F2] px-2 py-0.5 rounded-full">
                          {a.deptLabel}
                        </span>
                        <span className="text-[10.5px] font-medium text-[#3F3F3C] bg-[#FAFAF9] border border-[#E5E5E1] px-2 py-0.5 rounded-full">
                          {a.gateType === "final"
                            ? t("终审合并", "Final review")
                            : t("立项门禁", "Intake gate")}
                        </span>
                        <span className="text-[11px] text-[#989892]">
                          {t(`发起：${a.requester} · ${a.time}`, `By ${a.requester} · ${a.time}`)}
                        </span>
                        {approver && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#3F3F3C] bg-[#FAFAF9] border border-[#E8E8E5] rounded-full pl-0.5 pr-2 py-0.5">
                            <MemberAvatar member={approver} size="xs" />
                            <span>{t(`审批人：${approver.name}`, `Approver: ${approver.name}`)}</span>
                          </span>
                        )}
                      </div>
                      <h2 className="text-[14px] font-semibold text-[#141413] mt-2">
                        {a.title}
                      </h2>
                    </div>

                    {a.status === "pending" ? (
                      <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
                        {t("待决策", "Pending")}
                      </span>
                    ) : a.status === "approved" ? (
                      <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]">
                        {t("已批准", "Approved")}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]">
                        {t("已打回重做", "Rejected")}
                      </span>
                    )}
                  </div>

                  <p className="text-[13px] text-[#3F3F3C] leading-relaxed mt-2">
                    {a.summary}
                  </p>

                  <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                    {a.evidence.map((e, i) => (
                      <span
                        key={i}
                        className="font-mono-code text-[11px] px-2 py-0.5 rounded-sm bg-[#F7F7F5] border border-[#EAEAE6] text-[#3F3F3C]"
                      >
                        {e}
                      </span>
                    ))}
                  </div>

                  {isRejecting ? (
                    <div className="mt-3 pt-3 border-t border-[#EFEFED] flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={rejectNotes[a.id] ?? ""}
                        onChange={(e) =>
                          setRejectNotes((prev) => ({
                            ...prev,
                            [a.id]: e.target.value,
                          }))
                        }
                        placeholder={t(
                          "写下具体修改意见，将自动注入下一轮 Agent 执行...",
                          "Add change notes to guide the next Agent run...",
                        )}
                        className="flex-1 rounded-lg border border-[#D6D6D1] px-3 py-1.5 text-[12px] focus:outline-none focus:border-[#141413]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onConfirmReject(a.id, rejectNotes[a.id] ?? "");
                          setRejectNotes((prev) => ({ ...prev, [a.id]: "" }));
                        }}
                        className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium"
                      >
                        {t("提交打回", "Submit changes")}
                      </button>
                      <button
                        type="button"
                        onClick={onCancelReject}
                        className="codex-btn-ghost px-2.5 py-1.5 rounded-lg text-[12px]"
                      >
                        {t("取消", "Cancel")}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3.5 pt-3 border-t border-[#F0F0ED] flex items-center justify-between gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onInspectTask(a.taskId)}
                        className="text-[12px] font-medium text-[#686864] hover:text-[#141413] inline-flex items-center gap-1"
                      >
                        <span>{t("查看任务详情", "View task")}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      {a.status === "pending" && (
                        canAct ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onStartReject(a.id)}
                              className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
                            >
                              {t("批注打回", "Request changes")}
                            </button>
                            <button
                              type="button"
                              onClick={() => onApprove(a.id)}
                              className="codex-btn-primary px-3.5 py-1.5 rounded-lg text-[12px] font-medium"
                            >
                              {t("批准放行", "Approve")}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[12px] text-[#989892]">
                            {t(
                              `等待 ${approver?.name ?? "指定负责人"} 审批`,
                              `Awaiting approval from ${approver?.name ?? "reviewer"}`,
                            )}
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </main>
  );
}
