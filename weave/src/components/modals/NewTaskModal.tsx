import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { localizeDeptName, useI18n } from "../../services/i18n";
import type {
  AgentType,
  CreateTaskInput,
  Department,
  Member,
  TaskVisibility,
} from "../../types/weave";
import { Modal } from "../ui/Modal";

interface NewTaskModalProps {
  open: boolean;
  members: Member[];
  departments: Department[];
  defaultAssigneeId: string;
  onClose: () => void;
  onSubmit: (input: CreateTaskInput) => Promise<void>;
}

function isAbsoluteRepoPath(val: string): boolean {
  return /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(val);
}

export function NewTaskModal({
  open,
  members,
  departments,
  defaultAssigneeId,
  onClose,
  onSubmit,
}: NewTaskModalProps) {
  const [title, setTitle] = useState("");
  const [deptId, setDeptId] = useState(() => departments[0]?.id ?? "cross_domain");
  const [agentType, setAgentType] = useState<AgentType>("manual");
  const [gatePolicy, setGatePolicy] = useState<"strict" | "final_only">("strict");
  const [visibility, setVisibility] = useState<TaskVisibility>("dept");
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId);
  const [approverId, setApproverId] = useState(defaultAssigneeId);
  const [description, setDescription] = useState("");
  const [repoPath, setRepoPath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const { isEn, t } = useI18n();

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const fallback = defaultAssigneeId || members[0]?.id || "";
      setAssigneeId(fallback);
      setApproverId(fallback);
      if (departments.length > 0 && !departments.some((d) => d.id === deptId)) {
        setDeptId(departments[0].id);
      }
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, defaultAssigneeId, members, departments, deptId]);

  useEffect(() => {
    if (open && departments.length > 0 && !departments.some((d) => d.id === deptId)) {
      setDeptId(departments[0].id);
    }
  }, [open, departments, deptId]);

  const isOpenHandsAgent = agentType === "openhands_coder";
  const trimmedRepo = repoPath.trim();
  const repoLooksRelative =
    isOpenHandsAgent && trimmedRepo.length > 0 && !isAbsoluteRepoPath(trimmedRepo);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    if (repoLooksRelative) {
      setError(
        t(
          "目标仓库路径需为本地绝对目录（例如 D:\\path\\to\\repo）",
          "Repository path must be an absolute local directory (e.g., D:\\path\\to\\repo)",
        ),
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        title: title.trim(),
        deptId,
        agentType,
        gatePolicy,
        visibility,
        assigneeId,
        approverId: approverId || assigneeId,
        repoPath: isOpenHandsAgent ? trimmedRepo || undefined : undefined,
        description: description.trim(),
      });
      setTitle("");
      setDescription("");
      setRepoPath("");
      setDeptId(departments[0]?.id ?? "cross_domain");
      setAgentType("manual");
      setGatePolicy("strict");
      setVisibility("dept");
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("创建任务失败，请重试", "Failed to create task"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} maxWidthClass="max-w-lg" onClose={onClose}>
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold text-[#141413]">
          {t("发起新任务", "New Task")}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭", "Close")}
          className="p-1 rounded-md text-[#989892] hover:text-[#141413] hover:bg-[#F4F4F2]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
        <div>
          <label
            htmlFor="nt-title"
            className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
          >
            {t("任务标题", "Title")}
          </label>
          <input
            id="nt-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t(
              "例如：X-Glass Air 光学模组 BOM 降本测算与驱动适配",
              "e.g., X-Glass Air optical BOM cost & driver update",
            )}
            className="w-full rounded-lg border border-[#E2E2DF] px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="nt-dept"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("所属部门 / 团队", "Department / Team")}
            </label>
            <select
              id="nt-dept"
              value={deptId}
              onChange={(e) => setDeptId(e.target.value)}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {localizeDeptName(d.id, d.name, isEn)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="nt-agent"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("选择 Agent / 执行引擎", "Agent / Execution Engine")}
            </label>
            <select
              id="nt-agent"
              value={agentType}
              onChange={(e) => setAgentType(e.target.value as AgentType)}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              <option value="manual">
                {t("仅人工协作（不调自动 Agent）", "Manual collaboration (no automated agent)")}
              </option>
              <option value="openhands_coder">
                {t("OpenHands 编码 Agent", "OpenHands Coding Agent")}
              </option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="nt-assignee"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("指派负责人", "Assignee")}
            </label>
            <select
              id="nt-assignee"
              value={assigneeId}
              onChange={(e) => {
                setAssigneeId(e.target.value);
                if (!approverId) setApproverId(e.target.value);
              }}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              {members.length === 0 ? (
                <option value="">{t("暂未登录（无可选成员）", "Not signed in")}</option>
              ) : (
                members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.role}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label
              htmlFor="nt-approver"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("指定审批人", "Approver")}
            </label>
            <select
              id="nt-approver"
              value={approverId}
              onChange={(e) => setApproverId(e.target.value)}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="nt-vis"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("可见范围", "Visibility")}
            </label>
            <select
              id="nt-vis"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as TaskVisibility)}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              <option value="dept">{t("部门共享", "Dept")}</option>
              <option value="cross_dept">{t("跨部门公开", "Cross-Dept")}</option>
              <option value="private">{t("仅自己可见", "Private")}</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="nt-gate"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("人机审批策略", "Gate policy")}
            </label>
            <select
              id="nt-gate"
              value={gatePolicy}
              onChange={(e) =>
                setGatePolicy(e.target.value as "strict" | "final_only")
              }
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413]"
            >
              <option value="strict">{t("关键门禁必审", "Strict gate")}</option>
              <option value="final_only">{t("仅终审确认", "Final only")}</option>
            </select>
          </div>
        </div>

        {isOpenHandsAgent && (
          <div>
            <label
              htmlFor="nt-repo"
              className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
            >
              {t("目标仓库路径（本地目录）", "Target repository path (local)")}
            </label>
            <input
              id="nt-repo"
              type="text"
              value={repoPath}
              onChange={(e) => setRepoPath(e.target.value)}
              placeholder="D:\path\to\repo"
              className={`w-full font-mono-code rounded-lg border px-3 py-2 text-[12px] focus:outline-none ${
                repoLooksRelative
                  ? "border-[#FCA5A5] dark:border-[#F87171]/60 focus:border-[#B42318] dark:focus:border-[#FCA5A5]"
                  : "border-[#E2E2DF] focus:border-[#141413]"
              }`}
            />
            {!trimmedRepo ? (
              <p className="mt-1.5 text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-2.5 py-1.5">
                {t(
                  "提示：未填写本地仓库路径时，任务将保持非自动编码模式（不会触发本地 weave-kernel 自动改代码）。如需无头 OpenHands 自动编码，请填写绝对路径。",
                  "Note: Without a local repository path, this task stays in manual mode and will not be queued to local weave-kernel. Provide an absolute local path to enable headless OpenHands execution.",
                )}
              </p>
            ) : repoLooksRelative ? (
              <p className="mt-1.5 text-[11px] text-[#B42318]">
                {t(
                  "请输入本地绝对路径（如 D:\\projects\\my-repo 或 /workspace/repo）。",
                  "Please enter an absolute path (e.g., D:\\projects\\my-repo or /workspace/repo).",
                )}
              </p>
            ) : null}
          </div>
        )}

        <div>
          <label
            htmlFor="nt-desc"
            className="block text-[12px] font-medium text-[#3F3F3C] mb-1"
          >
            {t("需求说明与验收标准", "Description & acceptance criteria")}
          </label>
          <textarea
            id="nt-desc"
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t(
              "描述要达成的结果、参考文档或绝不能破坏的约束条件...",
              "Describe the expected outcome, references, and constraints...",
            )}
            className="w-full rounded-lg border border-[#E2E2DF] px-3 py-2 text-[13px] focus:outline-none focus:border-[#141413] resize-none"
          />
        </div>

        {error && (
          <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[12px] text-[#991B1B]">
            {error}
          </div>
        )}

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="codex-btn-ghost px-3.5 py-1.5 rounded-lg text-[12px] font-medium"
          >
            {t("取消", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="codex-btn-primary px-4 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-50"
          >
            {submitting
              ? t("创建中...", "Creating...")
              : t("立即创建并同步", "Create task")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
