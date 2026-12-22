import { Lock } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { TaskVisibility } from "../../types/weave";

export function VisibilityBadge({ visibility }: { visibility: TaskVisibility }) {
  const { t } = useI18n();
  if (visibility === "private") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-[#686864] bg-[#F4F4F2] border border-[#E5E5E1] shrink-0">
        <Lock className="w-3 h-3" />
        <span>{t("仅自己", "Private")}</span>
      </span>
    );
  }
  if (visibility === "dept") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] text-[#686864] bg-[#F7F7F5] border border-[#E5E5E1] shrink-0">
        {t("部门共享", "Dept")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] text-[#3F3F3C] bg-[#F7F7F5] border border-[#E5E5E1] shrink-0">
      {t("跨部门", "Shared")}
    </span>
  );
}
