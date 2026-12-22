import { useMemo, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Cpu,
  Pause,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { useI18n } from "../../services/i18n";
import type { KernelStatus } from "../../services/kernelClient";
import type { Member, TaskVisibility, WeaveTask } from "../../types/weave";
import { AvatarStack, MemberAvatar } from "../ui/MemberAvatar";
import { StatusPill } from "../ui/StatusPill";

interface TaskDetailViewProps {
  task: WeaveTask;
  members: Member[];
  currentUser: Member;
  selectedPhaseIndex: number;
  expandedTraces: Record<string, boolean>;
  kernelStatus: KernelStatus | null;
  activeLlmModel: string;
  onPauseTask: (taskId: string) => void;
  onResumeTask: (taskId: string) => void;
  onInterruptTask: (taskId: string) => void;
  onSelectPhase: (idx: number) => void;
  onToggleTrace: (key: string) => void;
  onUpdateVisibility: (taskId: string, visibility: TaskVisibility) => void;
  onDeleteTask: (taskId: string) => void;
  onSendComposer: (text: string, model: string) => void;
}

const EXECUTION_STATE_META: Record<
  string,
  { zh: string; en: string; cls: string }
> = {
  awaiting_intake: {
    zh: "待立项审批",
    en: "Awaiting intake",
    cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  },
  idle: {
    zh: "待命",
    en: "Idle",
    cls: "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]",
  },
  queued: {
    zh: "已入队",
    en: "Queued",
    cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  },
  running: {
    zh: "内核执行中",
    en: "Kernel running",
    cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]",
  },
  paused: {
    zh: "已暂停",
    en: "Paused",
    cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  },
  needs_intervention: {
    zh: "需人工介入",
    en: "Needs intervention",
    cls: "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]",
  },
  awaiting_review: {
    zh: "待终审放行",
    en: "Awaiting review",
    cls: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]",
  },
  completed: {
    zh: "已完成",
    en: "Completed",
    cls: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
  },
};

export function TaskDetailView({
  task,
  members,
  currentUser,
  selectedPhaseIndex,
  expandedTraces,
  kernelStatus,
  activeLlmModel,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onSelectPhase,
  onToggleTrace,
  onUpdateVisibility,
  onDeleteTask,
  onSendComposer,
}: TaskDetailViewProps) {
  const [composerText, setComposerText] = useState("");
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const { t } = useI18n();
  const effectiveModel = kernelStatus?.llmModel || activeLlmModel || "auto";

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const assignee = memberMap[task.assigneeId];
  const collaborators = task.collaboratorIds
    .map((id) => memberMap[id])
    .filter(Boolean) as Member[];

  const safePhaseIdx = Math.min(
    selectedPhaseIndex,
    Math.max(0, task.phases.length - 1),
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composerText.trim()) return;
    onSendComposer(composerText, effectiveModel);
    setComposerText("");
  };

  const execMeta = task.executionState
    ? EXECUTION_STATE_META[task.executionState] ?? {
        zh: task.executionState,
        en: task.executionState,
        cls: "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]",
      }
    : null;

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
      {/* Header */}
      <div className="h-14 shrink-0 border-b border-[#E8E8E5] px-[clamp(16px,3.5vw,40px)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[15px] font-semibold text-[#141413] truncate">
            {task.title}
          </h1>
          <StatusPill status={task.status} />
          {execMeta && (
            <span
              className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${execMeta.cls}`}
              title={`executionState: ${task.executionState}`}
            >
              {t(execMeta.zh, execMeta.en)}
            </span>
          )}
          <select
            aria-label="可见范围"
            value={task.visibility}
            onChange={(e) =>
              onUpdateVisibility(task.id, e.target.value as TaskVisibility)
            }
            className="hidden sm:inline-block rounded-full border border-[#E5E5E1] bg-[#F7F7F5] px-2.5 py-0.5 text-[11px] text-[#3F3F3C] focus:outline-none focus:border-[#141413] cursor-pointer"
          >
            <option value="cross_dept">{t("跨部门", "Cross-Dept")}</option>
            <option value="dept">{t("部门共享", "Dept")}</option>
            <option value="private">{t("仅自己", "Private")}</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {collaborators.length > 0 && (
            <div className="hidden md:flex items-center">
              <AvatarStack members={collaborators} size="md" max={4} />
            </div>
          )}
          {assignee && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[#686864] bg-[#F7F7F5] border border-[#E8E8E5] rounded-full pl-0.5 pr-2.5 py-0.5">
              <MemberAvatar member={assignee} size="xs" />
              <span>{t(`负责人：${assignee.name}`, `Owner: ${assignee.name}`)}</span>
            </span>
          )}
          {task.creatorId === currentUser.id && (
            <button
              type="button"
              onClick={() => onDeleteTask(task.id)}
              title={t("删除任务", "Delete task")}
              aria-label={t("删除任务", "Delete task")}
              className="p-1.5 rounded-lg text-[#989892] hover:text-[#B42318] hover:bg-[#FEF2F2] transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {kernelStatus?.kernelOnline &&
            (kernelStatus.activeTaskIds.includes(task.id) ||
              (task.agentType === "openhands_coder" &&
                (task.executionState === "running" ||
                  task.executionState === "paused"))) && (
              <div className="inline-flex items-center gap-1 rounded-full border border-[#E5E5E1] bg-[#F7F7F5] px-1.5 py-0.5">
                {task.executionState === "paused" ? (
                  <button
                    type="button"
                    onClick={() => onResumeTask(task.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#15803D] hover:bg-white transition"
                    title={t("继续执行", "Resume")}
                  >
                    <Play className="w-3 h-3" />
                    <span>{t("继续", "Resume")}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPauseTask(task.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B45309] hover:bg-white transition"
                    title={t("暂停执行", "Pause")}
                  >
                    <Pause className="w-3 h-3" />
                    <span>{t("暂停", "Pause")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onInterruptTask(task.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-[#B42318] hover:bg-white transition"
                  title={t("终止执行", "Stop")}
                >
                  <Square className="w-3 h-3" />
                  <span>{t("终止", "Stop")}</span>
                </button>
              </div>
            )}
        </div>
      </div>

      {/* Scrollable Timeline */}
      <div className="flex-1 overflow-y-auto px-[clamp(16px,4vw,48px)] py-5">
        <div className="w-full max-w-[1040px] mx-auto space-y-5">
          {(task.repoPath || task.ohConversationId) && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-[#686864] bg-[#FAFAF9] border border-[#E8E8E5] rounded-lg px-3 py-1.5">
              {task.repoPath && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892]">{t("目标仓库：", "Repo: ")}</span>
                  <span className="font-mono-code text-[#141413]">{task.repoPath}</span>
                </div>
              )}
              {task.ohConversationId && (
                <div className="truncate max-w-full">
                  <span className="text-[#989892]">{t("会话：", "Conv: ")}</span>
                  <span className="font-mono-code text-[#141413]">
                    {task.ohConversationId}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Horizontal Phase Stepper */}
          <div className="codex-card px-2.5 py-2 bg-[#FAFAF9]">
            <div className="flex items-center gap-1 flex-wrap">
              {task.phases.map((p, idx) => {
                const isSelected = safePhaseIdx === idx;
                return (
                  <div key={p.key} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectPhase(idx)}
                      className={`shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11.5px] transition ${
                        isSelected
                          ? "bg-white border border-[#D8D8D3] font-medium text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                          : "text-[#686864] hover:bg-[#F0F0ED] border border-transparent"
                      }`}
                    >
                      {p.status === "done" ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-[#141413] text-white flex items-center justify-center text-[9px]">
                          ✓
                        </span>
                      ) : p.status === "active" ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-[#EFF6FF] border border-[#2563EB] flex items-center justify-center">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse-dot" />
                        </span>
                      ) : (
                        <span className="w-3.5 h-3.5 rounded-full bg-white border border-[#D4D4CE] text-[#989892] flex items-center justify-center text-[9px]">
                          {idx + 1}
                        </span>
                      )}
                      <span>{p.label}</span>
                    </button>
                    {idx < task.phases.length - 1 && (
                      <span className="text-[#D4D4CE] text-[11px] shrink-0">→</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vertical Hairline Timeline */}
          <div className="relative pl-5 space-y-3.5 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-[#E8E8E5]">
            {task.phases.map((p, idx) => {
              const traceKey = `${task.id}_${p.key}`;
              const isExpanded = Boolean(expandedTraces[traceKey]);
              const isSelected = safePhaseIdx === idx;
              const nodeStyle =
                p.status === "done"
                  ? "bg-[#141413] border-[#141413]"
                  : p.status === "active"
                    ? "bg-white border-[#2563EB] ring-2 ring-[#EFF6FF]"
                    : "bg-white border-[#D4D4CE]";
              const actorMember = members.find((m) => m.name === p.actorName);

              return (
                <div key={p.key} className="relative">
                  <span
                    className={`absolute -left-5 top-4 w-[15px] h-[15px] rounded-full border-2 ${nodeStyle}`}
                  />
                  <div
                    className={`codex-card codex-card-interactive p-4 sm:p-5 ${
                      isSelected ? "border-[#C8C8C2]" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectPhase(idx)}
                          className="text-[13px] font-semibold text-[#141413] hover:underline"
                        >
                          {p.label}
                        </button>
                        <span className="text-[11px] font-mono-code text-[#989892]">
                          {p.time}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 text-[11px] text-[#989892] font-mono-code">
                        {p.actorName && (
                          <span className="inline-flex items-center gap-1 font-sans text-[#686864]">
                            {actorMember && (
                              <MemberAvatar member={actorMember} size="xs" />
                            )}
                            <span>{p.actorName}</span>
                          </span>
                        )}
                        <span>{p.duration}</span>
                        {p.tokens !== "-" && p.tokens !== "0" && (
                          <span>· {p.tokens} tok</span>
                        )}
                      </div>
                    </div>

                    <p className="mt-2 text-[13px] text-[#3F3F3C] leading-relaxed">
                      {p.summary}
                    </p>

                    <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        {p.traces.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => onToggleTrace(traceKey)}
                            className="text-[11px] font-medium text-[#686864] hover:text-[#141413] inline-flex items-center gap-1"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isExpanded
                                ? t("收起执行轨迹", "Hide trace")
                                : t(
                                    `展开执行轨迹 (${p.traces.length})`,
                                    `Show trace (${p.traces.length})`,
                                  )}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#989892]">
                            {t("等待上游门禁放行", "Waiting for upstream gate")}
                          </span>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-2.5 border-t border-[#F0F0ED] space-y-1.5">
                        {p.traces.map((tr, ti) => (
                          <div
                            key={ti}
                            className="flex items-start justify-between gap-3 text-[11px] font-mono-code bg-[#F9F9F8] border border-[#EFEFED] rounded-md px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <span className="text-[#141413] font-medium">
                                {tr.tool}
                              </span>
                              <span className="text-[#686864] ml-2">{tr.detail}</span>
                            </div>
                            <span className="text-[#989892] shrink-0">{tr.ms}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Real Headless OpenHands CodePatch Diff Preview */}
          {task.codeArtifact && (
            <div className="codex-card overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E8E8E5] bg-[#FAFAF9] flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[12.5px] font-semibold text-[#141413]">
                    {t("代码改动摘要", "Code Changes")}
                  </span>
                  <span className="font-mono-code text-[11px] px-2 py-0.5 rounded-full bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]">
                    {task.codeArtifact.testStatus}
                  </span>
                  <span className="font-mono-code text-[11px] text-[#686864]">
                    {task.diffStats}
                  </span>
                </div>
                <span className="font-mono-code text-[10.5px] text-[#989892]">
                  {task.codeArtifact.artifactId}
                </span>
              </div>

              {task.codeArtifact.summary && (
                <div className="px-4 py-2.5 text-[12.5px] text-[#3F3F3C] border-b border-[#EFEFED]">
                  {task.codeArtifact.summary}
                </div>
              )}

              {task.codeArtifact.files.length > 0 && (() => {
                const safeFileIdx = Math.min(
                  activeFileIdx,
                  task.codeArtifact.files.length - 1,
                );
                const activeFile = task.codeArtifact.files[safeFileIdx];
                const fileLines = activeFile?.lines ?? [];
                return (
                  <div>
                    <div className="px-3 py-2 border-b border-[#EFEFED] flex items-center gap-1.5 overflow-x-auto bg-white">
                      {task.codeArtifact.files.map((f, fi) => (
                        <button
                          key={f.name}
                          type="button"
                          onClick={() => setActiveFileIdx(fi)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-mono-code border transition ${
                            safeFileIdx === fi
                              ? "bg-[#F4F4F2] border-[#D6D6D1] text-[#141413] font-medium"
                              : "border-transparent text-[#686864] hover:bg-[#FAFAF9]"
                          }`}
                        >
                          {f.name} <span className="text-[#989892]">{f.stats}</span>
                        </button>
                      ))}
                    </div>
                    {fileLines.length > 0 ? (
                      <pre className="p-3 overflow-x-auto text-[11.5px] font-mono-code leading-relaxed m-0 bg-white">
                        {fileLines.map((ln, li) => {
                          const isMetaLine =
                            ln.type === "ctx" &&
                            (ln.text.startsWith("@@") ||
                              ln.text.startsWith("---") ||
                              ln.text.startsWith("+++") ||
                              ln.text.startsWith("["));
                          return (
                            <div
                              key={li}
                              className={
                                ln.type === "add"
                                  ? "diff-add px-2 rounded-sm"
                                  : ln.type === "del"
                                    ? "diff-del px-2 rounded-sm"
                                    : isMetaLine
                                      ? "px-2 text-[#1D4ED8] bg-[#F8FAFC] rounded-sm"
                                      : "px-2 text-[#686864]"
                              }
                            >
                              {ln.text}
                            </div>
                          );
                        })}
                      </pre>
                    ) : (
                      <div className="px-4 py-3 text-[11.5px] font-mono-code text-[#686864] bg-white">
                        {t(
                          "暂无文本行差异（文件可能为空、已删除元信息或二进制变更）",
                          "No text diff lines (empty, deleted metadata, or binary change)",
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Composer stamped with active simulated identity */}
      <div className="shrink-0 border-t border-[#E8E8E5] bg-white px-[clamp(16px,4vw,48px)] py-3">
        <form onSubmit={handleSubmit} className="w-full max-w-[1040px] mx-auto">
          <div className="rounded-xl border border-[#DFDFDB] bg-white focus-within:border-[#141413] transition-colors p-2.5">
            <textarea
              rows={2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder={
                currentUser.id === "__guest__"
                  ? t(
                      "请先登录万寰 / 星瀚账号，或输入补充要求...",
                      "Sign in first, or type follow-up instructions...",
                    )
                  : t(
                      `以「${currentUser.name} · ${currentUser.role}」身份输入补充要求或纠偏指令...`,
                      `Send follow-up as ${currentUser.name} · ${currentUser.role}...`,
                    )
              }
              className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-[#141413] placeholder-[#989892] focus:outline-none px-1"
            />
            <div className="mt-2 pt-2 border-t border-[#F0F0ED] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {task.agentType === "openhands_coder" && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-mono-code text-[#3F3F3C] bg-[#F7F7F5] border border-[#E5E5E1] rounded-full px-2.5 py-1"
                    title={t("当前内核配置的编码模型", "Active model configured for weave-kernel")}
                  >
                    <span>{effectiveModel}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] text-[#686864] bg-[#F7F7F5] border border-[#E8E8E5] rounded-full px-2.5 py-1">
                  <Cpu className="w-3 h-3" />
                  <span>
                    {task.agentType === "openhands_coder"
                      ? t("OpenHands 编码 Agent", "OpenHands Coder")
                      : t("仅人工协作", "Manual")}
                  </span>
                </span>
              </div>
              <button
                type="submit"
                className="codex-btn-primary w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                title="发送指令"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
