import { useState } from "react";
import { ChevronDown, ChevronRight, FileDiff } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { DiffFile, WeaveMessage } from "../../types/weave";

export interface InlineDiffCardProps {
  message: WeaveMessage;
}

/**
 * Inline CodePatch diff card rendered inside the conversation thread.
 * Headless design: zero :3000 OpenHands Web UI links.
 */
export function InlineDiffCard({ message }: InlineDiffCardProps) {
  const { t } = useI18n();
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [collapsed, setCollapsed] = useState(false);

  const meta = message.metadata ?? {};
  const files = Array.isArray(meta.files) ? (meta.files as DiffFile[]) : [];
  const diffStats = typeof meta.diffStats === "string" ? meta.diffStats : "";
  const testStatus = typeof meta.testStatus === "string" ? meta.testStatus : "";
  const artifactId = typeof meta.artifactId === "string" ? meta.artifactId : "";
  const summary =
    message.content ||
    (typeof meta.summary === "string" ? meta.summary : "");

  const safeIdx = Math.min(activeFileIdx, Math.max(0, files.length - 1));
  const activeFile = files[safeIdx];
  const lines = activeFile?.lines ?? [];

  return (
    <div data-testid="inline-diff-card" className="codex-card overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#E8E8E5] dark:border-[#373e47] bg-[#FAFAF9] dark:bg-[#252b33] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {files.length > 0 && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={
                collapsed ? t("展开代码改动", "Expand diff") : t("折叠代码改动", "Collapse diff")
              }
              className="p-0.5 rounded text-[#686864] dark:text-[#909dab] hover:text-[#141413] dark:hover:text-[#cdd9e5]"
            >
              {collapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <FileDiff className="w-4 h-4 text-[#141413] dark:text-[#cdd9e5] shrink-0" />
          <span className="text-[12.5px] font-semibold text-[#141413] dark:text-[#cdd9e5]">
            {t("代码改动摘要", "Code Changes")}
          </span>
          {testStatus && (
            <span
              className={`font-mono-code text-[10.5px] px-2 py-0.5 rounded-full border ${
                /fail|error/i.test(testStatus)
                  ? "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"
                  : "bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]"
              }`}
            >
              {testStatus}
            </span>
          )}
          {diffStats && (
            <span className="font-mono-code text-[11px] text-[#686864] dark:text-[#909dab]">
              {diffStats}
            </span>
          )}
        </div>
        {artifactId && (
          <span className="font-mono-code text-[10.5px] text-[#989892] dark:text-[#768390]">
            {artifactId}
          </span>
        )}
      </div>

      {summary && (
        <div className="px-4 py-2 text-[12.5px] text-[#3F3F3C] dark:text-[#adbac7] border-b border-[#EFEFED] dark:border-[#373e47]">
          {summary}
        </div>
      )}

      {files.length > 0 && !collapsed && (
        <div>
          <div className="px-3 py-1.5 border-b border-[#EFEFED] dark:border-[#373e47] flex items-center gap-1.5 overflow-x-auto bg-white dark:bg-[#22272e]">
            {files.map((f, fi) => (
              <button
                key={f.name || fi}
                type="button"
                onClick={() => setActiveFileIdx(fi)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono-code border transition ${
                  safeIdx === fi
                    ? "bg-[#F4F4F2] dark:bg-[#2d333b] border-[#D6D6D1] dark:border-[#444c56] text-[#141413] dark:text-[#cdd9e5] font-medium"
                    : "border-transparent text-[#686864] dark:text-[#909dab] hover:bg-[#FAFAF9] dark:hover:bg-[#2d333b]"
                }`}
              >
                {f.name}{" "}
                <span className="text-[#989892] dark:text-[#768390]">
                  {f.stats}
                </span>
              </button>
            ))}
          </div>
          {lines.length > 0 && (
            <pre className="p-3 overflow-x-auto text-[11.5px] font-mono-code leading-relaxed m-0 bg-white dark:bg-[#22272e] max-h-96 overflow-y-auto">
              {lines.map((ln, li) => (
                <div
                  key={li}
                  className={
                    ln.type === "add"
                      ? "diff-add px-2 rounded-xs"
                      : ln.type === "del"
                        ? "diff-del px-2 rounded-xs"
                        : "px-2 text-[#686864] dark:text-[#909dab]"
                  }
                >
                  {ln.text}
                </div>
              ))}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
