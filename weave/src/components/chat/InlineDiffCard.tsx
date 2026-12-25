import { useState } from "react";
import { FileDiff } from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { DiffFile, WeaveMessage } from "../../types/weave";

/**
 * Inline CodePatch diff card rendered inside the conversation thread.
 * Headless design: zero :3000 OpenHands Web UI links.
 */
export function InlineDiffCard({ message }: { message: WeaveMessage }) {
  const { t } = useI18n();
  const [activeFileIdx, setActiveFileIdx] = useState(0);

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
      <div className="px-4 py-2.5 border-b border-[#E8E8E5] bg-[#FAFAF9] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <FileDiff className="w-4 h-4 text-[#141413] shrink-0" />
          <span className="text-[12.5px] font-semibold text-[#141413]">
            {t("代码改动摘要", "Code Changes")}
          </span>
          {testStatus && (
            <span className="font-mono-code text-[10.5px] px-2 py-0.5 rounded-full bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]">
              {testStatus}
            </span>
          )}
          {diffStats && (
            <span className="font-mono-code text-[11px] text-[#686864]">
              {diffStats}
            </span>
          )}
        </div>
        {artifactId && (
          <span className="font-mono-code text-[10.5px] text-[#989892]">
            {artifactId}
          </span>
        )}
      </div>

      {summary && (
        <div className="px-4 py-2 text-[12.5px] text-[#3F3F3C] border-b border-[#EFEFED]">
          {summary}
        </div>
      )}

      {files.length > 0 && (
        <div>
          <div className="px-3 py-1.5 border-b border-[#EFEFED] flex items-center gap-1.5 overflow-x-auto bg-white">
            {files.map((f, fi) => (
              <button
                key={f.name || fi}
                type="button"
                onClick={() => setActiveFileIdx(fi)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono-code border transition ${
                  safeIdx === fi
                    ? "bg-[#F4F4F2] border-[#D6D6D1] text-[#141413] font-medium"
                    : "border-transparent text-[#686864] hover:bg-[#FAFAF9]"
                }`}
              >
                {f.name} <span className="text-[#989892]">{f.stats}</span>
              </button>
            ))}
          </div>
          {lines.length > 0 && (
            <pre className="p-3 overflow-x-auto text-[11.5px] font-mono-code leading-relaxed m-0 bg-white max-h-96 overflow-y-auto">
              {lines.map((ln, li) => (
                <div
                  key={li}
                  className={
                    ln.type === "add"
                      ? "diff-add px-2 rounded-sm"
                      : ln.type === "del"
                        ? "diff-del px-2 rounded-sm"
                        : "px-2 text-[#686864]"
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
