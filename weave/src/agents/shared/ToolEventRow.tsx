import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Terminal,
  Wrench,
} from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { WeaveMessage } from "../../types/weave";

export interface ToolEventRowProps {
  message: WeaveMessage;
}

/**
 * Compact collapsible inline row fallback for tool executions and observations.
 */
export function ToolEventRow({ message }: ToolEventRowProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const meta = message.metadata ?? {};
  const toolName = String(meta.tool || message.senderName || "tool");
  const isObs = meta.kind === "tool_observation";
  const isError = Boolean(meta.isError) || meta.status === "error";
  const command = typeof meta.command === "string" ? meta.command : "";
  const filePath = typeof meta.path === "string" ? meta.path : "";
  const thought = typeof meta.thought === "string" ? meta.thought : "";
  const output = typeof meta.output === "string" ? meta.output : "";
  const exitCode =
    typeof meta.exitCode === "number" ? meta.exitCode : undefined;

  const isTerminal =
    toolName.toLowerCase().includes("terminal") ||
    toolName.toLowerCase().includes("bash") ||
    toolName.toLowerCase().includes("cmd");
  const isFile =
    toolName.toLowerCase().includes("file") ||
    toolName.toLowerCase().includes("editor") ||
    toolName.toLowerCase().includes("str_replace");

  const Icon = isTerminal ? Terminal : isFile ? FileCode2 : Wrench;

  const titleLabel = isObs
    ? t(`${toolName} 输出`, `${toolName} output`)
    : command
      ? command
      : filePath
        ? filePath
        : message.content.split("\n")[0]?.slice(0, 120) || toolName;

  const detailsBody = output || message.content || thought;
  const hasDetails = Boolean(detailsBody || thought);

  return (
    <div data-testid="tool-event-row" className="my-0.5 pl-1">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-left border transition ${
          expanded
            ? "bg-[#F7F7F5] dark:bg-[#242422] border-[#DFDFDB] dark:border-[#3F3F3A] text-[#141413] dark:text-[#F1F1EE]"
            : "bg-transparent border-transparent hover:bg-[#F7F7F5] dark:hover:bg-[#242422] hover:border-[#EAEAE6] dark:hover:border-[#2E2E2A] text-[#686864] dark:text-[#A4A49D]"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {hasDetails ? (
            expanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#989892] dark:text-[#76766F]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#989892] dark:text-[#76766F]" />
            )
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <Icon className="w-3.5 h-3.5 shrink-0 text-[#686864] dark:text-[#A4A49D]" />
          <span className="font-mono-code text-[11px] font-medium text-[#3F3F3C] dark:text-[#D2D2CC] shrink-0">
            {toolName}
          </span>
          <span className="font-mono-code text-[11.5px] text-[#686864] dark:text-[#A4A49D] truncate">
            {titleLabel}
          </span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {exitCode !== undefined && (
            <span
              className={`font-mono-code text-[10px] px-1.5 py-0.5 rounded border ${
                exitCode === 0
                  ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
                  : "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"
              }`}
            >
              exit {exitCode}
            </span>
          )}
          {isError ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#B42318] dark:text-[#FCA5A5]" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#86EFAC]" />
          )}
        </span>
      </button>

      {expanded && hasDetails && (
        <div className="ml-6 mt-1.5 mb-1 pl-3 border-l border-[#E5E5E1] dark:border-[#2E2E2A] space-y-2">
          {thought && (
            <div className="text-[12px] text-[#686864] dark:text-[#A4A49D] leading-relaxed">
              {thought}
            </div>
          )}
          {detailsBody && (
            <pre className="m-0 p-2.5 rounded-lg bg-[#FAFAF9] dark:bg-[#20201E] border border-[#E8E8E5] dark:border-[#2E2E2A] text-[11.5px] font-mono-code text-[#3F3F3C] dark:text-[#D2D2CC] overflow-x-auto max-h-72 overflow-y-auto whitespace-pre-wrap break-all">
              {detailsBody}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
