import { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Code2,
  Cpu,
  Database,
  FileText,
  GitMerge,
  Globe,
  Headphones,
  Layers,
  Lock,
  MessageSquare,
  Pencil,
  PenTool,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { OPTIONAL_PLUGINS } from "../../data/catalog";
import { localizeDeptName, useI18n } from "../../services/i18n";
import type { Department, DepartmentPluginInput } from "../../types/weave";
import { Modal } from "../ui/Modal";

interface PluginModalProps {
  open: boolean;
  departments: Department[];
  canManage: boolean;
  onClose: () => void;
  onCreate: (input: DepartmentPluginInput) => Promise<void>;
  onUpdate: (
    deptId: string,
    patch: Partial<Omit<DepartmentPluginInput, "id">>,
  ) => Promise<void>;
  onDelete: (deptId: string) => Promise<void>;
}

const ICON_OPTIONS = [
  { id: "git-merge", labelZh: "流程", labelEn: "Workflow", Icon: GitMerge },
  { id: "file-text", labelZh: "文档", labelEn: "Docs", Icon: FileText },
  { id: "code-2", labelZh: "编码", labelEn: "Code", Icon: Code2 },
  { id: "cpu", labelZh: "硬件", labelEn: "Hardware", Icon: Cpu },
  { id: "sparkles", labelZh: "算法", labelEn: "AI", Icon: Sparkles },
  { id: "pen-tool", labelZh: "内容", labelEn: "Content", Icon: PenTool },
  { id: "headphones", labelZh: "客服", labelEn: "Support", Icon: Headphones },
  { id: "layers", labelZh: "平台", labelEn: "Platform", Icon: Layers },
  { id: "shield", labelZh: "合规", labelEn: "Compliance", Icon: Shield },
  { id: "briefcase", labelZh: "业务", labelEn: "Business", Icon: Briefcase },
  { id: "database", labelZh: "数据", labelEn: "Data", Icon: Database },
  { id: "globe", labelZh: "海外", labelEn: "Global", Icon: Globe },
  { id: "wrench", labelZh: "运维", labelEn: "Ops", Icon: Wrench },
  { id: "message-square", labelZh: "沟通", labelEn: "Comms", Icon: MessageSquare },
];

type OrgDepartmentForm = {
  id: string;
  name: string;
  label: string;
  icon: string;
  description: string;
  sortOrder: number;
};

const EMPTY_FORM: OrgDepartmentForm = {
  id: "",
  name: "",
  label: "",
  icon: "file-text",
  description: "",
  sortOrder: 100,
};

export function PluginModal({
  open,
  departments,
  canManage,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: PluginModalProps) {
  const { isEn, t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<OrgDepartmentForm>(EMPTY_FORM);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setShowForm(false);
      setForm(EMPTY_FORM);
      setConfirmDeleteId(null);
      setError(null);
    }
  }, [open]);

  const iconMap = useMemo(
    () => Object.fromEntries(ICON_OPTIONS.map((o) => [o.id, o.Icon])),
    [],
  );

  const resetForm = () => {
    setEditingId(null);
    setShowForm(false);
    setForm(EMPTY_FORM);
    setError(null);
  };

  const startCreate = (preset?: Partial<OrgDepartmentForm>) => {
    setEditingId(null);
    setConfirmDeleteId(null);
    setError(null);
    const maxSort = departments.reduce(
      (acc, d) => Math.max(acc, d.sortOrder ?? 0),
      0,
    );
    setForm({
      ...EMPTY_FORM,
      sortOrder: maxSort + 10,
      ...preset,
    });
    setShowForm(true);
  };

  const startEdit = (dept: Department) => {
    setEditingId(dept.id);
    setConfirmDeleteId(null);
    setError(null);
    setForm({
      id: dept.id,
      name: dept.name,
      label: dept.label || dept.name,
      icon: dept.icon || "file-text",
      description: dept.description || "",
      sortOrder: dept.sortOrder ?? 100,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setError(null);
    const trimmedId = form.id.trim().toLowerCase();
    const trimmedName = form.name.trim();
    if (!editingId && !/^[a-z][a-z0-9_]{1,62}$/.test(trimmedId)) {
      setError(
        t(
          "部门 ID 须以小写字母开头，仅含小写字母、数字和下划线（2~63 位）",
          "ID must start with a lowercase letter and use only a-z, 0-9, _ (2-63 chars)",
        ),
      );
      return;
    }
    if (!trimmedName) {
      setError(t("请填写部门名称", "Please enter a department name"));
      return;
    }
    setSubmitting(true);
    try {
      const payload: Omit<DepartmentPluginInput, "id"> = {
        name: trimmedName,
        label: form.label.trim() || trimmedName,
        icon: form.icon,
        description: form.description.trim(),
        sortOrder: Number.isFinite(Number(form.sortOrder))
          ? Number(form.sortOrder)
          : 100,
      };
      if (editingId) {
        await onUpdate(editingId, payload);
      } else {
        await onCreate({ id: trimmedId, ...payload });
      }
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("保存部门失败", "Failed to save department"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (deptId: string) => {
    if (!canManage) return;
    setError(null);
    setSubmitting(true);
    try {
      await onDelete(deptId);
      setConfirmDeleteId(null);
      if (editingId === deptId) resetForm();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("删除部门失败", "Failed to delete department"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} maxWidthClass="max-w-2xl" onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#141413]">
            {t("管理部门与团队", "Manage Departments & Teams")}
          </h3>
          <p className="text-[12px] text-[#686864] mt-0.5">
            {t(
              "维护纯组织架构部门与团队，实时同步至云端数据库；仅限管理员账号 15688532358@163.com 操作。",
              "Manage organizational departments and teams synced to cloud database; restricted to admin 15688532358@163.com.",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("关闭", "Close")}
          className="p-1 rounded-md text-[#989892] hover:text-[#141413] hover:bg-[#F4F4F2]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!canManage && (
        <div className="mt-4 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2.5 text-[12px] text-[#92400E] dark:text-[#e3b341] flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            {t(
              "当前账号为只读权限，仅 15688532358@163.com 可新增、修改或删除部门与团队。",
              "Read-only access. Only 15688532358@163.com can add, edit, or delete departments.",
            )}
          </span>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[12px] text-[#B42318]">
          {error}
        </div>
      )}

      {/* Action Bar + Quick Presets */}
      {canManage && !showForm && (
        <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {OPTIONAL_PLUGINS.filter(
              (p) => !departments.some((d) => d.id === p.id),
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  startCreate({
                    id: preset.id,
                    name: preset.name,
                    label: preset.name,
                    icon: preset.icon,
                    description: preset.description,
                  })
                }
                className="codex-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-medium"
              >
                + {localizeDeptName(preset.id, preset.name, isEn)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => startCreate()}
            className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t("新增部门 / 团队", "New department")}</span>
          </button>
        </div>
      )}

      {/* Add / Edit Form */}
      {canManage && showForm && (
        <form
          onSubmit={handleSubmit}
          className="mt-4 rounded-xl border border-[#E2E2DF] bg-[#FAFAF9] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[#141413]">
              {editingId
                ? t(`编辑部门：${editingId}`, `Edit: ${editingId}`)
                : t("新增部门 / 团队", "New department / team")}
            </span>
            <button
              type="button"
              onClick={resetForm}
              className="text-[11.5px] text-[#686864] hover:text-[#141413]"
            >
              {t("取消", "Cancel")}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
                {t("部门 ID（唯一英文标识）", "Department ID")}
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingId)}
                value={form.id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, id: e.target.value }))
                }
                placeholder="e.g. content_ops"
                className="w-full font-mono-code rounded-lg border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#141413] disabled:bg-[#EFEFED] disabled:text-[#686864]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
                {t("显示名称", "Display name")}
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder={t("例如：自媒体与内容", "e.g., Content Ops")}
                className="w-full rounded-lg border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#141413]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
                {t("简称 / 展示标签（可选，默认同名称）", "Short label (optional)")}
              </label>
              <input
                type="text"
                value={form.label}
                onChange={(e) =>
                  setForm((f) => ({ ...f, label: e.target.value }))
                }
                placeholder={form.name || t("默认与显示名称一致", "Defaults to name")}
                className="w-full rounded-lg border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#141413]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
                {t("排序号（越小越靠前）", "Sort order")}
              </label>
              <input
                type="number"
                value={form.sortOrder}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    sortOrder: Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#141413]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
              {t("图标", "Icon")}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ICON_OPTIONS.map(({ id, labelZh, labelEn, Icon }) => {
                const active = form.icon === id;
                const label = t(labelZh, labelEn);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, icon: id }))}
                    title={label}
                    aria-label={label}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center transition ${
                      active
                        ? "bg-[#141413] text-white border-[#141413] dark:border-[#539bf5]"
                        : "bg-white text-[#686864] border-[#E5E5E1] hover:border-[#CFCFC9]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#3F3F3C] mb-1">
              {t("职责说明（可选）", "Description (optional)")}
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              placeholder={t(
                "简述该部门或小队的职责范围与协作内容...",
                "Describe the team's responsibilities...",
              )}
              className="w-full rounded-lg border border-[#E2E2DF] bg-white px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#141413]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="codex-btn-primary px-3.5 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-50"
            >
              {submitting
                ? t("保存中...", "Saving...")
                : editingId
                  ? t("保存修改", "Save changes")
                  : t("添加部门", "Create department")}
            </button>
          </div>
        </form>
      )}

      {/* Existing Departments List */}
      <div className="mt-4 max-h-[340px] overflow-y-auto divide-y divide-[#EFEFED] border border-[#E8E8E5] rounded-xl bg-white">
        {departments.length === 0 ? (
          <div className="p-6 text-center text-[12px] text-[#989892]">
            {t("暂无部门或团队", "No departments configured")}
          </div>
        ) : (
          departments.map((dept) => {
            const Icon = iconMap[dept.icon] ?? FileText;
            const isConfirming = confirmDeleteId === dept.id;
            return (
              <div
                key={dept.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-[#F4F4F2] border border-[#E5E5E1] flex items-center justify-center shrink-0 text-[#3F3F3C]">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12.5px] font-medium text-[#141413]">
                        {dept.name}
                      </span>
                      {dept.label && dept.label !== dept.name && (
                        <span className="text-[11px] text-[#686864]">
                          ({dept.label})
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-mono-code text-[#989892] truncate">
                      {dept.id}
                      {dept.sortOrder !== undefined ? ` · #${dept.sortOrder}` : ""}
                      {dept.description ? ` · ${dept.description}` : ""}
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="flex items-center gap-1 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleDelete(dept.id)}
                          className="px-2 py-1 rounded-md text-[11px] font-medium bg-[#B42318] text-white hover:bg-[#912018] disabled:opacity-50"
                        >
                          {t("确认删除", "Confirm")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-md text-[11px] text-[#686864] hover:bg-[#F4F4F2]"
                        >
                          {t("取消", "Cancel")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(dept)}
                          title={t("编辑", "Edit")}
                          aria-label={t("编辑", "Edit")}
                          className="p-1.5 rounded-md text-[#686864] hover:text-[#141413] hover:bg-[#F4F4F2]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(dept.id)}
                          title={t("删除", "Delete")}
                          aria-label={t("删除", "Delete")}
                          className="p-1.5 rounded-md text-[#989892] hover:text-[#B42318] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
