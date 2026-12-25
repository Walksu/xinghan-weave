import { useMemo, useState } from "react";
import {
  Briefcase,
  Code2,
  Cpu,
  Database,
  FileText,
  GitMerge,
  Globe,
  Headphones,
  Inbox,
  Layers,
  MessageSquare,
  PenTool,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { localizeDeptName, useI18n } from "../../services/i18n";
import { groupTasksByRecency } from "../../utils/taskGrouping";
import type { ActiveView, Department, Member, WeaveTask } from "../../types/weave";
import { MemberAvatar } from "../ui/MemberAvatar";

interface SidebarProps {
  openMobile: boolean;
  activeView: ActiveView;
  selectedDeptId: string | null;
  selectedTaskId: string;
  pendingApprovalCount: number;
  currentUserId: string;
  members: Member[];
  departments: Department[];
  canManageDepartments: boolean;
  tasks: WeaveTask[];
  onCloseMobile: () => void;
  onOpenNewTask: () => void;
  onOpenPluginModal: () => void;
  onSelectGlobalNav: (view: "inbox" | "all" | "settings") => void;
  onSelectDept: (deptId: string) => void;
  onSelectTask: (taskId: string) => void;
  onDeleteTask?: (taskId: string) => void;
}

const DEPT_ICONS: Record<string, typeof FileText> = {
  "git-merge": GitMerge,
  "file-text": FileText,
  "code-2": Code2,
  cpu: Cpu,
  sparkles: Sparkles,
  "pen-tool": PenTool,
  headphones: Headphones,
  layers: Layers,
  shield: Shield,
  briefcase: Briefcase,
  database: Database,
  globe: Globe,
  wrench: Wrench,
  "message-square": MessageSquare,
};

export function Sidebar({
  openMobile,
  activeView,
  selectedDeptId,
  selectedTaskId,
  pendingApprovalCount,
  currentUserId,
  members,
  departments,
  canManageDepartments,
  tasks,
  onCloseMobile,
  onOpenNewTask,
  onOpenPluginModal,
  onSelectGlobalNav,
  onSelectDept,
  onSelectTask,
  onDeleteTask,
}: SidebarProps) {
  const [recentScope, setRecentScope] = useState<"mine" | "shared">("mine");
  const { isEn, t } = useI18n();

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  const visibleRecentTasks = useMemo(() => {
    if (recentScope === "mine") {
      return tasks.filter(
        (t) =>
          t.creatorId === currentUserId ||
          t.assigneeId === currentUserId ||
          t.collaboratorIds.includes(currentUserId),
      );
    }
    return tasks.filter((t) => t.visibility !== "private");
  }, [tasks, recentScope, currentUserId]);

  const groupedRecentTasks = useMemo(
    () => groupTasksByRecency(visibleRecentTasks),
    [visibleRecentTasks],
  );

  const visibleTaskCount = useMemo(() => {
    return tasks.filter(
      (task) =>
        task.visibility !== "private" ||
        task.creatorId === currentUserId ||
        task.assigneeId === currentUserId ||
        task.collaboratorIds.includes(currentUserId),
    ).length;
  }, [tasks, currentUserId]);

  const deptTaskCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const task of tasks) {
      const visible =
        task.visibility !== "private" ||
        task.creatorId === currentUserId ||
        task.assigneeId === currentUserId ||
        task.collaboratorIds.includes(currentUserId);
      if (visible) {
        counts[task.deptId] = (counts[task.deptId] ?? 0) + 1;
      }
    }
    return counts;
  }, [tasks, currentUserId]);

  return (
    <>
      {openMobile && (
        <div
          onClick={onCloseMobile}
          aria-hidden="true"
          className="fixed inset-0 top-10 bg-black/20 dark:bg-black/50 backdrop-blur-[1px] z-30 lg:hidden transition-opacity"
        />
      )}
      <aside
        className={`fixed lg:static top-10 bottom-0 left-0 z-40 w-[78vw] max-w-[280px] lg:w-[19%] lg:min-w-[210px] lg:max-w-[300px] shrink-0 bg-[#F9F9F8] border-r border-[#E8E8E5] flex flex-col justify-between transform lg:translate-x-0 transition-transform duration-200 ease-out ${
          openMobile ? "translate-x-0 shadow-2xl lg:shadow-none" : "-translate-x-full"
        }`}
      >
        <div className="p-3 flex flex-col gap-4 overflow-y-auto flex-1">
          <button
            type="button"
            onClick={onOpenNewTask}
            className="codex-btn-primary w-full h-9 rounded-lg px-3 text-[13px] font-medium flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("发起新任务", "New task")}</span>
          </button>

          <nav className="space-y-0.5" aria-label={t("全局视图", "Global views")}>
            <button
              type="button"
              onClick={() => {
                onSelectGlobalNav("inbox");
                onCloseMobile();
              }}
              className={`nav-item ${activeView === "inbox" ? "active" : ""} w-full px-2.5 py-1.5 text-[13px] text-[#3F3F3C] flex items-center justify-between`}
            >
              <span className="flex items-center gap-2">
                <Inbox className="w-4 h-4 text-[#686864]" />
                <span>{t("审批收件箱", "Approvals")}</span>
              </span>
              <span
                className={
                  pendingApprovalCount > 0
                    ? "tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]"
                    : "tabular-nums text-[11px] text-[#989892]"
                }
              >
                {pendingApprovalCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectGlobalNav("all");
                onCloseMobile();
              }}
              className={`nav-item ${activeView === "all" ? "active" : ""} w-full px-2.5 py-1.5 text-[13px] text-[#3F3F3C] flex items-center justify-between`}
            >
              <span className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#686864]" />
                <span>{t("全部任务", "All tasks")}</span>
              </span>
              <span className="tabular-nums text-[11px] text-[#989892]">
                {visibleTaskCount}
              </span>
            </button>
          </nav>

          <div>
            <div className="px-2.5 mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#989892] tracking-wide">
                {t("部门与团队", "Departments & Teams")}
              </span>
            </div>
            <nav className="space-y-0.5" aria-label={t("部门与团队", "Departments & Teams")}>
              {departments.map((d) => {
                const Icon = DEPT_ICONS[d.icon] ?? FileText;
                const isActive = activeView === "dept" && selectedDeptId === d.id;
                const count = deptTaskCounts[d.id] ?? 0;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      onSelectDept(d.id);
                      onCloseMobile();
                    }}
                    className={`nav-item ${isActive ? "active" : ""} w-full px-2.5 py-1.5 text-[13px] text-[#3F3F3C] flex items-center justify-between gap-2`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-[#686864] shrink-0" />
                      <span className="truncate">{localizeDeptName(d.id, d.name, isEn)}</span>
                    </span>
                    <span className="tabular-nums text-[11px] text-[#989892] shrink-0">
                      {count}
                    </span>
                  </button>
                );
              })}
            </nav>
            {canManageDepartments && (
              <button
                type="button"
                onClick={onOpenPluginModal}
                className="mt-1.5 w-full px-2.5 py-1.5 rounded-lg text-[12px] text-[#686864] hover:text-[#141413] hover:bg-[#EFEFED] flex items-center gap-2 transition"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t("管理部门与团队", "Manage departments")}</span>
              </button>
            )}
          </div>

          {/* Recent collaborations with mini segmented toggle */}
          <div>
            <div className="px-2 mb-1.5 flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-[#989892] tracking-wide shrink-0">
                {t("最近协作", "Recent")}
              </span>
              <div className="inline-flex items-center p-0.5 rounded-md bg-[#EFEFED] text-[10px]">
                <button
                  type="button"
                  onClick={() => setRecentScope("mine")}
                  className={`px-1.5 py-0.5 rounded transition ${
                    recentScope === "mine"
                      ? "bg-white text-[#141413] font-medium shadow-xs"
                      : "text-[#686864] hover:text-[#141413]"
                  }`}
                >
                  {t("我参与", "Mine")}
                </button>
                <button
                  type="button"
                  onClick={() => setRecentScope("shared")}
                  className={`px-1.5 py-0.5 rounded transition ${
                    recentScope === "shared"
                      ? "bg-white text-[#141413] font-medium shadow-xs"
                      : "text-[#686864] hover:text-[#141413]"
                  }`}
                >
                  {t("部门共享", "Shared")}
                </button>
              </div>
            </div>
            <div className="space-y-2.5">
              {groupedRecentTasks.length === 0 ? (
                <div className="px-2.5 py-2 text-[11px] text-[#989892]">
                  {t("暂无对应任务", "No matching tasks")}
                </div>
              ) : (
                groupedRecentTasks.map((group) => (
                  <div key={group.key} className="space-y-0.5">
                    <div className="px-2.5 pt-0.5 pb-0.5 text-[10px] font-medium text-[#989892]">
                      {isEn ? group.labelEn : group.labelZh}
                    </div>
                    {group.tasks.map((task) => {
                      const isSelected =
                        activeView === "task_detail" && selectedTaskId === task.id;
                      const dotColor =
                        task.status === "running"
                          ? "bg-[#2563EB]"
                          : task.status === "needs_approval"
                            ? "bg-[#D97706]"
                            : "bg-[#16A34A]";
                      const assignee = memberMap[task.assigneeId];
                      const canDelete = Boolean(
                        onDeleteTask && task.creatorId === currentUserId,
                      );
                      return (
                        <div
                          key={task.id}
                          className={`group nav-item ${isSelected ? "active" : ""} w-full px-2 py-1.5 flex items-center justify-between gap-1.5`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTask(task.id);
                              onCloseMobile();
                            }}
                            className="flex-1 min-w-0 text-left flex items-center gap-2"
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`}
                            />
                            <span className="text-[12px] text-[#3F3F3C] truncate">
                              {task.title}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {canDelete && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteTask?.(task.id);
                                }}
                                title={t("删除任务", "Delete task")}
                                aria-label={t("删除任务", "Delete task")}
                                className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-[#989892] hover:text-[#B42318] hover:bg-[#FEF2F2] transition"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                            {assignee && (
                              <MemberAvatar member={assignee} size="xs" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="p-2.5 border-t border-[#E8E8E5] bg-[#F9F9F8]">
          <button
            type="button"
            onClick={() => {
              onSelectGlobalNav("settings");
              onCloseMobile();
            }}
            className={`nav-item ${activeView === "settings" ? "active" : ""} w-full px-2.5 py-1.5 text-[13px] text-[#3F3F3C] flex items-center gap-2`}
          >
            <Settings className="w-4 h-4 text-[#686864]" />
            <span>{t("设置", "Settings")}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
