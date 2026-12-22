import { X } from "lucide-react";
import { useI18n } from "../../services/i18n";
import { OPTIONAL_PLUGINS } from "../../data/catalog";
import type { Department } from "../../types/weave";
import { Modal } from "../ui/Modal";

interface PluginModalProps {
  open: boolean;
  departments: Department[];
  onClose: () => void;
  onInstall: (pluginId: string) => void;
}

export function PluginModal({
  open,
  departments,
  onClose,
  onInstall,
}: PluginModalProps) {
  const { t } = useI18n();
  return (
    <Modal open={open} maxWidthClass="max-w-lg" onClose={onClose}>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-semibold text-[#141413]">
            {t("接入新部门插件包", "Add Department Plugin")}
          </h3>
          <p className="text-[12px] text-[#686864] mt-0.5">
            {t("在 ", "Declare in ")}
            <span className="font-mono-code">WEAVE/weave-domains/</span>{" "}
            {t("中声明即可热加载，无需改内核", "to hot-load without touching core.")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-[#989892] hover:text-[#141413] hover:bg-[#F4F4F2]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-4 space-y-2.5">
        {OPTIONAL_PLUGINS.map((plugin) => {
          const installed = departments.some((d) => d.id === plugin.id);
          return (
            <div
              key={plugin.id}
              className="codex-card p-3 flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-[13px] font-medium text-[#141413]">
                  {plugin.name}{" "}
                  <span className="font-mono-code text-[11px] text-[#989892]">
                    {plugin.id}
                  </span>
                </div>
                <div className="text-[11px] text-[#686864] mt-0.5">
                  {plugin.description}
                </div>
              </div>
              <button
                type="button"
                disabled={installed}
                onClick={() => onInstall(plugin.id)}
                className="codex-btn-ghost px-3 py-1 rounded-full text-[11px] font-medium shrink-0 disabled:opacity-50 disabled:cursor-default"
              >
                {installed ? t("已启用", "Enabled") : t("一键启用", "Enable")}
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
