import { useI18n } from "../../services/i18n";
import type { TaskStatus } from "../../types/weave";

export function StatusPill({ status }: { status: TaskStatus }) {
  const { t } = useI18n();
  if (status === "running") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse-dot" />
        {t("执行中", "Running")}
      </span>
    );
  }
  if (status === "needs_approval") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" />
        {t("待审批", "Pending")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]">
      <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
      {t("已完成", "Done")}
    </span>
  );
}
