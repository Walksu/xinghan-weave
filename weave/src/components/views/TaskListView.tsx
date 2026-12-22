import { useMemo, useState } from "react";
import { localizeDeptName, useI18n } from "../../services/i18n";
import type { Department, Member, WeaveTask } from "../../types/weave";
import { AvatarStack, MemberAvatar } from "../ui/MemberAvatar";
import { StatusPill } from "../ui/StatusPill";
import { VisibilityBadge } from "../ui/VisibilityBadge";

type FilterKey = "all" | "assigned_to_me" | "created_by_me" | "needs_approval";

interface TaskListViewProps {
  mode: "all" | "dept";
  department?: Department;
  members: Member[];
  currentUserId: string;
  tasks: WeaveTask[];
  onOpenTask: (taskId: string) => void;
  onOpenNewTask: () => void;
}

export function TaskListView({
  mode,
  department,
  members,
  currentUserId,
  tasks,
  onOpenTask,
  onOpenNewTask,
}: TaskListViewProps) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");
  const [memberFilterId, setMemberFilterId] = useState<string>("all");
  const { isEn, t } = useI18n();

  const memberMap = useMemo(
    () => Object.fromEntries(members.map((m) => [m.id, m])),
    [members],
  );

  // Scope tasks by current view (all vs department) and privacy visibility
  const baseTasks = useMemo(() => {
    const visibleToUser = tasks.filter(
      (t) =>
        t.visibility !== "private" ||
        t.creatorId === currentUserId ||
        t.assigneeId === currentUserId ||
        t.collaboratorIds.includes(currentUserId),
    );
    if (mode === "all") return visibleToUser;
    return visibleToUser.filter((t) => t.deptId === department?.id);
  }, [tasks, mode, department?.id, currentUserId]);

  const deptMembers = useMemo(() => {
    if (mode === "all" || !department) return members;
    const participantIds = new Set<string>();
    for (const t of baseTasks) {
      participantIds.add(t.creatorId);
      participantIds.add(t.assigneeId);
      for (const cid of t.collaboratorIds) participantIds.add(cid);
    }
    const list = members.filter(
      (m) => m.deptId === department.id || participantIds.has(m.id),
    );
    return list.length > 0 ? list : members;
  }, [mode, department, members, baseTasks]);

  const pendingApprovalCount = useMemo(
    () => baseTasks.filter((t) => t.status === "needs_approval").length,
    [baseTasks],
  );

  const filteredTasks = useMemo(() => {
    return baseTasks.filter((t) => {
      if (activeFilter === "assigned_to_me" && t.assigneeId !== currentUserId) {
        return false;
      }
      if (activeFilter === "created_by_me" && t.creatorId !== currentUserId) {
        return false;
      }
      if (activeFilter === "needs_approval" && t.status !== "needs_approval") {
        return false;
      }
      if (
        memberFilterId !== "all" &&
        t.assigneeId !== memberFilterId &&
        t.creatorId !== memberFilterId &&
        !t.collaboratorIds.includes(memberFilterId)
      ) {
        return false;
      }
      return true;
    });
  }, [baseTasks, activeFilter, memberFilterId, currentUserId]);

  const title =
    mode === "all"
      ? t("全部任务", "All Tasks")
      : department
        ? localizeDeptName(department.id, department.name, isEn)
        : t("部门与团队", "Department");

  const filterPills: Array<{ key: FilterKey; label: string }> = [
    { key: "all", label: t("全部", "All") },
    { key: "assigned_to_me", label: t("我负责", "Assigned to me") },
    { key: "created_by_me", label: t("我发起", "Created by me") },
    {
      key: "needs_approval",
      label: t(`待审批 (${pendingApprovalCount})`, `Pending (${pendingApprovalCount})`),
    },
  ];

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
      {/* Header matching Mockup 1 */}
      <div className="h-14 shrink-0 border-b border-[#E8E8E5] px-[clamp(16px,3.5vw,40px)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[16px] font-semibold tracking-tight text-[#141413] truncate">
            {title}
          </h1>
          <span className="text-[14px] font-medium text-[#686864] shrink-0">
            · {t(`${filteredTasks.length} 个任务`, `${filteredTasks.length} tasks`)}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Clickable member stack */}
          <button
            type="button"
            onClick={() => setMemberFilterId("all")}
            title={t("点击显示全部成员任务", "Show all members")}
            className="hidden sm:inline-flex items-center gap-2 rounded-full py-0.5 px-1 hover:bg-[#F4F4F2] transition"
          >
            <AvatarStack members={deptMembers} size="md" max={4} />
            <span className="text-[12px] text-[#686864] tabular-nums">
              {t(`${deptMembers.length} 位成员`, `${deptMembers.length} members`)}
            </span>
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-[clamp(16px,3.5vw,40px)] py-5">
        <div className="w-full max-w-[1080px] mx-auto space-y-4">
          {/* Filter Pills + Member Select Row */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {filterPills.map((pill) => {
                const active = activeFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setActiveFilter(pill.key)}
                    className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition ${
                      active
                        ? "bg-[#141413] text-white"
                        : "bg-white text-[#3F3F3C] border border-[#E5E5E1] hover:bg-[#F7F7F5]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="member-filter" className="sr-only">
                {t("按成员筛选", "Filter by member")}
              </label>
              <select
                id="member-filter"
                value={memberFilterId}
                onChange={(e) => setMemberFilterId(e.target.value)}
                className="rounded-lg border border-[#E5E5E1] bg-white px-3 py-1.5 text-[12px] text-[#3F3F3C] focus:outline-none focus:border-[#141413] cursor-pointer"
              >
                <option value="all">{t("成员：全部", "Member: All")}</option>
                {deptMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {t(`成员：${m.name}（${m.role}）`, `${m.name} (${m.role})`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Task Rows Card */}
          {filteredTasks.length === 0 ? (
            <div className="codex-card p-10 text-center">
              <p className="text-[13px] text-[#686864]">
                {t("当前筛选条件下暂无任务", "No tasks match the current filter")}
              </p>
              <div className="mt-3 flex items-center justify-center gap-2">
                {(activeFilter !== "all" || memberFilterId !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFilter("all");
                      setMemberFilterId("all");
                    }}
                    className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
                  >
                    {t("清除筛选", "Clear filters")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="codex-btn-primary px-3.5 py-1.5 rounded-lg text-[12px] font-medium"
                >
                  {t("发起新任务", "New task")}
                </button>
              </div>
            </div>
          ) : (
            <div className="codex-card overflow-hidden divide-y divide-[#EFEFED]">
              {filteredTasks.map((task) => {
                const assignee = memberMap[task.assigneeId];
                const rowMembers = task.collaboratorIds
                  .map((id) => memberMap[id])
                  .filter(Boolean) as Member[];
                const isOpenHands = task.agentType === "openhands_coder";

                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onOpenTask(task.id)}
                    className="w-full px-5 py-4 text-left hover:bg-[#FAFAF9] transition flex items-center justify-between gap-4"
                  >
                    {/* Left: Title + metadata */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13.5px] font-semibold text-[#141413] truncate">
                          {task.title}
                        </span>
                        <span
                          className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            isOpenHands
                              ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]"
                              : "bg-[#F7F7F5] border-[#E5E5E1] text-[#686864]"
                          }`}
                        >
                          {isOpenHands
                            ? t("OpenHands 编码", "OpenHands Coder")
                            : t("人工协作", "Manual")}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[#686864] flex-wrap">
                        <span>{task.deptLabel}</span>
                        <span>·</span>
                        <span className="font-mono-code">
                          {task.diffStats.startsWith("+") ? (
                            <>
                              <span className="text-[#15803D]">
                                {task.diffStats.split(" ")[0]}
                              </span>{" "}
                              <span className="text-[#B91C1C]">
                                {task.diffStats.split(" ")[1]}
                              </span>
                            </>
                          ) : (
                            <span className="text-[#3F3F3C]">{task.diffStats}</span>
                          )}
                        </span>
                        {task.branch && (
                          <>
                            <span>·</span>
                            <span className="font-mono-code text-[#989892]">
                              {task.branch}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Visibility + Owner Avatars + Status + Time */}
                    <div className="flex items-center gap-3.5 shrink-0">
                      <div className="hidden md:flex">
                        <VisibilityBadge visibility={task.visibility} />
                      </div>

                      <div className="hidden sm:flex items-center gap-2 w-[108px]">
                        {rowMembers.length > 1 ? (
                          <AvatarStack members={rowMembers} size="md" max={2} />
                        ) : assignee ? (
                          <MemberAvatar member={assignee} size="md" />
                        ) : null}
                        <span className="text-[12px] text-[#3F3F3C] truncate">
                          {assignee?.name ?? (isEn ? "Unassigned" : "未指派")}
                        </span>
                      </div>

                      <div className="w-[74px] flex justify-start">
                        <StatusPill status={task.status} />
                      </div>

                      <span className="text-[11.5px] text-[#686864] hidden lg:inline w-[64px] text-right tabular-nums">
                        {task.updatedAt}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
