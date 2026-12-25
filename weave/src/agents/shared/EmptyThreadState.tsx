import type { ReactNode } from "react";
import { MessageSquareText } from "lucide-react";
import { useI18n } from "../../services/i18n";

export interface EmptyThreadStateProps {
  title?: string;
  description?: string;
  icon?: ReactNode;
}

/**
 * Shared empty thread placeholder rendered when persisted weave_messages is empty.
 * Never synthesizes fallback rows from legacy phase summaries.
 */
export function EmptyThreadState({
  title,
  description,
  icon,
}: EmptyThreadStateProps = {}) {
  const { t } = useI18n();

  return (
    <div
      data-testid="empty-thread-state"
      className="py-16 flex flex-col items-center justify-center text-center gap-2 text-[#989892] dark:text-[#768390]"
    >
      <div className="w-10 h-10 rounded-full bg-[#F4F4F2] dark:bg-[#2d333b] border border-[#E8E8E5] dark:border-[#373e47] flex items-center justify-center">
        {icon ?? (
          <MessageSquareText className="w-5 h-5 text-[#686864] dark:text-[#909dab]" />
        )}
      </div>
      <div className="text-[13.5px] font-medium text-[#3F3F3C] dark:text-[#adbac7]">
        {title || t("暂无对话消息记录", "No conversation messages yet")}
      </div>
      <p className="text-[12px] max-w-md m-0 text-[#989892] dark:text-[#768390]">
        {description ||
          t(
            "此任务尚未产生持久化对话消息。您可以在下方输入框发送补充要求或协作说明开始对话。",
            "No persisted messages exist for this task yet. Send a message below to start the thread.",
          )}
      </p>
    </div>
  );
}
