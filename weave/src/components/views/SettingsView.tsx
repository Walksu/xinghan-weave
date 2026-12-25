import { useEffect, useState } from "react";
import {
  Cpu,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  PlusCircle,
  Plug,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "lucide-react";
import { Languages } from "lucide-react";
import { localizeDeptName, useI18n } from "../../services/i18n";
import type { KernelStatus } from "../../services/kernelClient";
import { probeLocalEndpoint } from "../../services/openhandsProbe";
import { DEFAULT_SETTINGS } from "../../services/settingsStorage";
import { checkBackendHealth } from "../../services/wanhuanAuth";
import type {
  Department,
  Member,
  SettingsTab,
  ThemeMode,
  WeaveSettings,
} from "../../types/weave";

interface SettingsViewProps {
  settings: WeaveSettings;
  departments: Department[];
  canManageDepartments: boolean;
  isAuthenticated: boolean;
  currentUser: Member;
  authEmail: string | null;
  autostartEnabled: boolean;
  lastSyncedAt: string | null;
  isSyncingData: boolean;
  kernelConnUrl: string | null;
  kernelStatus: KernelStatus | null;
  kernelError: string | null;
  onStartEngine: () => void;
  onStopEngine: () => void;
  onRestartKernel: () => void;
  onSave: (next: WeaveSettings) => void;
  onReset: () => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeLanguage: (language: "zh-CN" | "en-US") => void;
  onChangeAutostart: (enabled: boolean) => void;
  onClearCacheAndSync: () => void;
  onOpenPluginModal: () => void;
  onNotify: (msg: string) => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
  { id: "general", label: "通用", icon: SlidersHorizontal },
  { id: "models", label: "模型与决策", icon: Sparkles },
  { id: "openhands", label: "OpenHands 引擎", icon: Cpu },
  { id: "plugins", label: "部门与 Agent", icon: Plug },
];

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  desc: string;
  icon: typeof Sun;
}> = [
  { id: "light", label: "浅色", desc: "明亮纸感工作台", icon: Sun },
  { id: "dark", label: "深色", desc: "柔和暖灰暗色", icon: Moon },
  { id: "system", label: "跟随系统", desc: "自动匹配 Windows 外观", icon: Monitor },
];

export function SettingsView({
  settings,
  departments,
  canManageDepartments,
  isAuthenticated,
  currentUser,
  authEmail,
  autostartEnabled,
  lastSyncedAt,
  isSyncingData,
  kernelConnUrl,
  kernelStatus,
  kernelError,
  onStartEngine,
  onStopEngine,
  onRestartKernel,
  onSave,
  onReset,
  onChangeTheme,
  onChangeLanguage,
  onChangeAutostart,
  onClearCacheAndSync,
  onOpenPluginModal,
  onNotify,
}: SettingsViewProps) {
  const { isEn, t } = useI18n();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [draft, setDraft] = useState<WeaveSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [testingWanhuan, setTestingWanhuan] = useState(false);
  const [wanhuanHealthMsg, setWanhuanHealthMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [testingAix, setTestingAix] = useState(false);
  const [aixHealthMsg, setAixHealthMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [testingOh, setTestingOh] = useState(false);
  const [ohHealthMsg, setOhHealthMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      theme: settings.theme,
      language: settings.language,
      autoStart: settings.autoStart,
    }));
  }, [settings.theme, settings.language, settings.autoStart]);

  const isDirty =
    JSON.stringify({
      ...draft,
      theme: settings.theme,
      language: settings.language,
      autoStart: settings.autoStart,
    }) !== JSON.stringify(settings);

  const update = <K extends keyof WeaveSettings>(key: K, value: WeaveSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...draft,
      theme: settings.theme,
      language: settings.language,
      autoStart: settings.autoStart,
    });
  };

  const handleClearLlmApiKey = () => {
    const next: WeaveSettings = {
      ...draft,
      llmApiKey: "",
      theme: settings.theme,
      language: settings.language,
      autoStart: settings.autoStart,
    };
    setDraft(next);
    onSave(next);
    onNotify(t("已清空并同步移除内核 API Key", "Cleared saved LLM API Key"));
  };

  const handleReset = () => {
    onReset();
    setDraft({ ...DEFAULT_SETTINGS });
  };

  const handleTestConnection = async (label: "OpenHands" | "aiXdecision", url: string) => {
    if (label === "OpenHands") {
      setTestingOh(true);
      setOhHealthMsg(null);
      const res = await probeLocalEndpoint(url);
      setTestingOh(false);
      const text = res.ok
        ? t(`端口可达 (${url})`, `Reachable (${url})`)
        : t(`未检测到服务：${res.error || "不可达"}`, `Unreachable: ${res.error || "failed"}`);
      setOhHealthMsg({ ok: res.ok, text });
      onNotify(`OpenHands ${text}`);
      return;
    }
    setTestingAix(true);
    setAixHealthMsg(null);
    const res = await probeLocalEndpoint(url);
    setTestingAix(false);
    const text = res.ok
      ? t(`端口可达 (${url})`, `Reachable (${url})`)
      : t(`未检测到服务：${res.error || "不可达"}`, `Unreachable: ${res.error || "failed"}`);
    setAixHealthMsg({ ok: res.ok, text });
    onNotify(`aiXdecision ${text}`);
  };

  const handleTestWanhuan = async () => {
    setTestingWanhuan(true);
    setWanhuanHealthMsg(null);
    const result = await checkBackendHealth(draft.wanhuanApiBaseUrl);
    setTestingWanhuan(false);
    if (result.ok) {
      const text = t(
        `连接正常${result.status ? `（${result.status}）` : ""}`,
        `Connected${result.status ? ` (${result.status})` : ""}`,
      );
      setWanhuanHealthMsg({ ok: true, text });
      onNotify(t(`万寰 / 星瀚后端 ${text}`, `Wanhuan / Xinghan backend ${text}`));
    } else {
      const text = t(
        `连接失败：${result.error || "未知错误"}`,
        `Connection failed: ${result.error || "Unknown error"}`,
      );
      setWanhuanHealthMsg({ ok: false, text });
      onNotify(t(`万寰 / 星瀚后端${text}`, `Wanhuan / Xinghan backend ${text}`));
    }
  };

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
      {/* Header */}
      <div className="h-12 shrink-0 border-b border-[#E8E8E5] px-[clamp(16px,3vw,36px)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Settings className="w-4 h-4 text-[#686864]" />
          <h1 className="text-[14px] font-semibold text-[#141413] truncate">
            {t("系统设置", "Settings")}
          </h1>
          {isDirty && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
              {t("未保存", "Unsaved")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="codex-btn-ghost px-2.5 py-1 rounded-lg text-[12px] font-medium inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t("恢复默认", "Reset")}</span>
          </button>
          <button
            type="submit"
            form="weave-settings-form"
            disabled={!isDirty}
            className="codex-btn-primary px-3.5 py-1 rounded-lg text-[12px] font-medium disabled:opacity-40 disabled:cursor-default"
          >
            {t("保存设置", "Save")}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-[clamp(16px,4vw,48px)] py-6">
        <form
          id="weave-settings-form"
          onSubmit={handleSave}
          className="w-full max-w-[960px] mx-auto space-y-5"
        >
          {/* Segmented Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F4F4F2] border border-[#E8E8E5]">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] transition ${
                    active
                      ? "bg-white text-[#141413] font-medium shadow-subtle border border-[#E5E5E1]"
                      : "text-[#686864] hover:text-[#141413] border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>
                    {tab.id === "general"
                      ? t("通用", "General")
                      : tab.id === "models"
                        ? t("模型与决策", "Models & Decision")
                        : tab.id === "openhands"
                          ? t("OpenHands 引擎", "OpenHands")
                          : t("部门与 Agent", "Depts & Agents")}
                  </span>
                </button>
              );
            })}
          </div>

          {/* General Tab */}
          {activeTab === "general" && (
            <div className="space-y-4">
              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("外观主题", "Appearance")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "切换后立即生效，自动保存至当前客户端",
                      "Applies immediately and persists locally",
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {THEME_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = settings.theme === opt.id;
                    const label =
                      opt.id === "light"
                        ? t("浅色", "Light")
                        : opt.id === "dark"
                          ? t("深色", "Dark")
                          : t("跟随系统", "System");
                    const desc =
                      opt.id === "light"
                        ? t("明亮纸感工作台", "Crisp light canvas")
                        : opt.id === "dark"
                          ? t("柔和暖灰暗色", "Warm dark palette")
                          : t("自动匹配 Windows 外观", "Match OS theme");
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeTheme(opt.id)}
                        className={`flex items-center gap-3 rounded-xl px-3.5 py-3 text-left border transition ${
                          active
                            ? "bg-[#F4F4F2] border-[#141413] text-[#141413]"
                            : "bg-[#FAFAF9] border-[#E8E8E5] text-[#686864] hover:border-[#CFCFC9] hover:text-[#141413]"
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-[#141413] text-white border-[#141413]"
                              : "bg-white text-[#686864] border-[#E5E5E1]"
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[#141413]">
                            {label}
                          </div>
                          <div className="text-[11px] text-[#686864] truncate">
                            {desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("界面语言", "Language")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "在简体中文与英文界面之间即时切换",
                      "Switch immediately between Chinese and English UI",
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      { id: "zh-CN", label: "简体中文", desc: t("默认中文工作台", "Simplified Chinese UI") },
                      { id: "en-US", label: "English", desc: "English interface" },
                    ] as const
                  ).map((langOpt) => {
                    const active = settings.language === langOpt.id;
                    return (
                      <button
                        key={langOpt.id}
                        type="button"
                        onClick={() => onChangeLanguage(langOpt.id)}
                        className={`flex items-center gap-3 rounded-xl px-3.5 py-3 text-left border transition ${
                          active
                            ? "bg-[#F4F4F2] border-[#141413] text-[#141413]"
                            : "bg-[#FAFAF9] border-[#E8E8E5] text-[#686864] hover:border-[#CFCFC9] hover:text-[#141413]"
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-[#141413] text-white border-[#141413]"
                              : "bg-white text-[#686864] border-[#E5E5E1]"
                          }`}
                        >
                          <Languages className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[#141413]">
                            {langOpt.label}
                          </div>
                          <div className="text-[11px] text-[#686864] truncate">
                            {langOpt.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("个人信息", "Profile")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {isAuthenticated
                      ? t(
                          "已与万寰 / 星瀚企业账号实时同步",
                          "Synced live from your Wanhuan / Xinghan account",
                        )
                      : t(
                          "登录万寰 / 星瀚账号后自动同步真实企业身份",
                          "Sign in to sync your corporate profile",
                        )}
                  </p>
                </div>
                {isAuthenticated ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
                    <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                      <div className="text-[11px] text-[#989892]">{t("姓名", "Name")}</div>
                      <div className="font-medium text-[#141413] mt-0.5">{currentUser.name}</div>
                    </div>
                    <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                      <div className="text-[11px] text-[#989892]">{t("部门 / 岗位", "Dept / Role")}</div>
                      <div className="font-medium text-[#141413] mt-0.5">{currentUser.role}</div>
                    </div>
                    <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                      <div className="text-[11px] text-[#989892]">{t("企业邮箱", "Email")}</div>
                      <div className="font-mono-code text-[12px] text-[#141413] mt-0.5 truncate">
                        {authEmail || "-"}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3.5 py-2.5 text-[12px] text-[#686864]">
                    {t(
                      "当前未登录，请点击右上角「登录账号」授权同步。",
                      "Not signed in yet. Click Sign in in the top bar.",
                    )}
                  </div>
                )}
              </div>

              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("万寰 / 星瀚账号后端", "Wanhuan / Xinghan Backend")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "用于真实登录、同步企业成员身份与部门信息（/api/auth/login 与 /api/weave/*）",
                      "Handles SSO auth, member sync, and department info (/api/auth/login & /api/weave/*)",
                    )}
                  </p>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                    {t("后端服务地址", "Backend API URL")}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={draft.wanhuanApiBaseUrl}
                      onChange={(e) => {
                        update("wanhuanApiBaseUrl", e.target.value);
                        setWanhuanHealthMsg(null);
                      }}
                      placeholder="https://122.51.249.16"
                      className="flex-1 font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                    />
                    <button
                      type="button"
                      disabled={testingWanhuan}
                      onClick={handleTestWanhuan}
                      className="codex-btn-ghost px-3.5 py-2 rounded-lg text-[12px] font-medium shrink-0 disabled:opacity-50"
                    >
                      {testingWanhuan
                        ? t("检测中...", "Testing...")
                        : t("测试连接", "Test")}
                    </button>
                  </div>
                  {wanhuanHealthMsg && (
                    <div
                      className={`mt-2 text-[11.5px] ${
                        wanhuanHealthMsg.ok ? "text-[#15803D]" : "text-[#B42318]"
                      }`}
                    >
                      {wanhuanHealthMsg.text}
                    </div>
                  )}
                </div>
              </div>

              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("工作区与偏好", "Workspace & Preferences")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "本地配置仅保存在当前客户端，接入 weave-kernel 后将同步至中枢",
                      "Stored locally until synced with weave-kernel",
                    )}
                  </p>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                    {t("集团 Agent 根目录", "Agent Workspace Root")}
                  </label>
                  <input
                    type="text"
                    value={draft.workspaceRoot}
                    onChange={(e) => update("workspaceRoot", e.target.value)}
                    className="w-full font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between rounded-lg border border-[#E8E8E5] bg-[#FAFAF9] px-3 py-2 cursor-pointer">
                    <span className="text-[12px] text-[#3F3F3C]">
                      {t("开机自启动", "Launch at startup")}
                    </span>
                    <input
                      type="checkbox"
                      checked={autostartEnabled}
                      onChange={(e) => onChangeAutostart(e.target.checked)}
                      className="w-4 h-4 accent-[#141413]"
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-lg border border-[#E8E8E5] bg-[#FAFAF9] px-3 py-2 cursor-pointer">
                    <span className="text-[12px] text-[#3F3F3C]">
                      {t("待审批桌面通知提醒", "Desktop approval notifications")}
                    </span>
                    <input
                      type="checkbox"
                      checked={draft.desktopNotifications}
                      onChange={(e) =>
                        update("desktopNotifications", e.target.checked)
                      }
                      className="w-4 h-4 accent-[#141413]"
                    />
                  </label>
                </div>
                <div className="pt-2 border-t border-[#F0F0ED] flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-[11.5px] text-[#686864]">
                    {t("本地增量缓存（IndexedDB）：", "Local delta cache (IndexedDB): ")}
                    <span className="font-mono-code text-[#3F3F3C]">
                      {lastSyncedAt
                        ? new Date(lastSyncedAt).toLocaleTimeString()
                        : t("尚未同步", "Not synced")}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isSyncingData || !isAuthenticated}
                    onClick={onClearCacheAndSync}
                    className="codex-btn-ghost px-3 py-1 rounded-lg text-[11.5px] font-medium disabled:opacity-40"
                  >
                    {isSyncingData
                      ? t("同步中...", "Syncing...")
                      : t("清空缓存并全量同步", "Clear cache & full sync")}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Models & aiXdecision Tab */}
          {activeTab === "models" && (
            <div className="space-y-4">
              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("编码模型配置", "Coding Model Configuration")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "保存后自动同步至内置 weave-kernel，直接作用于 OpenHands 编码会话",
                      "Synced automatically to embedded weave-kernel for OpenHands coding runs",
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                      {t("默认编码模型名称", "Default Coding Model")}
                    </label>
                    <input
                      type="text"
                      value={draft.llmModel}
                      onChange={(e) => update("llmModel", e.target.value)}
                      placeholder="openai/deepseek-chat"
                      className="w-full font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                      API Base URL
                    </label>
                    <input
                      type="text"
                      value={draft.llmBaseUrl}
                      onChange={(e) => update("llmBaseUrl", e.target.value)}
                      className="w-full font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[12px] font-medium text-[#3F3F3C]">
                      API Key
                    </label>
                    {(draft.llmApiKey.trim().length > 0 || kernelStatus?.hasLlmKey) && (
                      <button
                        type="button"
                        onClick={handleClearLlmApiKey}
                        className="text-[11px] font-medium text-[#B42318] hover:underline"
                      >
                        {t("清空已保存密钥", "Clear saved key")}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showKey ? "text" : "password"}
                      value={draft.llmApiKey}
                      onChange={(e) => update("llmApiKey", e.target.value)}
                      placeholder="sk-..."
                      className="w-full font-mono-code rounded-lg border border-[#E2E2DF] pl-3 pr-9 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#989892] hover:text-[#141413]"
                      aria-label={showKey ? t("隐藏密钥", "Hide API key") : t("显示密钥", "Show API key")}
                      title={showKey ? t("隐藏密钥", "Hide API key") : t("显示密钥", "Show API key")}
                    >
                      {showKey ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="codex-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[13px] font-semibold text-[#141413]">
                        {t("aiXdecision 决策门禁服务", "aiXdecision Gate Service")}
                      </h2>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F4F4F2] border border-[#E5E5E1] text-[#686864]">
                        {t("P3 预留", "Planned P3")}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#686864] mt-0.5">
                      {t(
                        "用于软门禁裁决与防死循环检测（当前仅支持连通性探测，尚未接入任务流）",
                        "Reserved for soft-gate scoring and loop detection (probe only for now)",
                      )}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[12px] text-[#3F3F3C] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={draft.aixdecisionEnabled}
                      onChange={(e) =>
                        update("aixdecisionEnabled", e.target.checked)
                      }
                      className="w-4 h-4 accent-[#141413]"
                    />
                    <span>{t("启用", "Enable")}</span>
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={draft.aixdecisionUrl}
                    disabled={!draft.aixdecisionEnabled}
                    onChange={(e) => {
                      update("aixdecisionUrl", e.target.value);
                      setAixHealthMsg(null);
                    }}
                    className="flex-1 font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413] disabled:bg-[#F7F7F5] disabled:text-[#989892]"
                  />
                  <button
                    type="button"
                    disabled={!draft.aixdecisionEnabled || testingAix}
                    onClick={() =>
                      handleTestConnection("aiXdecision", draft.aixdecisionUrl)
                    }
                    className="codex-btn-ghost px-3.5 py-2 rounded-lg text-[12px] font-medium shrink-0 disabled:opacity-40"
                  >
                    {testingAix ? t("检测中...", "Testing...") : t("测试连接", "Test")}
                  </button>
                </div>
                {aixHealthMsg && (
                  <div
                    className={`text-[11.5px] ${
                      aixHealthMsg.ok ? "text-[#15803D]" : "text-[#B42318]"
                    }`}
                  >
                    {aixHealthMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* OpenHands Tab */}
          {activeTab === "openhands" && (
            <div className="space-y-4">
              <div className="codex-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[13px] font-semibold text-[#141413]">
                        {t("内置 weave-kernel 自动托管", "Embedded weave-kernel")}
                      </h2>
                      <span
                        className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border ${
                          kernelStatus?.engineRunning
                            ? "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]"
                            : kernelStatus?.engineStarting
                              ? "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
                              : kernelStatus?.kernelOnline
                                ? "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4] dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/50"
                                : kernelError
                                  ? "bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"
                                  : "bg-[#F4F4F2] text-[#686864] border-[#E5E5E1]"
                        }`}
                      >
                        {kernelStatus?.engineRunning
                          ? t("引擎运行中", "Engine running")
                          : kernelStatus?.engineStarting
                            ? t("引擎启动中", "Starting")
                            : kernelStatus?.kernelOnline
                              ? t("内核在线 · 待命", "Kernel ready")
                              : kernelError
                                ? t("内核异常", "Error")
                                : t("未运行", "Offline")}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#686864] mt-0.5">
                      {t(
                        "随桌面客户端自动启停，无需手动命令行启动；存在排队编码任务时自动拉起无头 OpenHands 引擎。",
                        "Starts and stops automatically with the desktop app; launches headless OpenHands on demand.",
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {kernelStatus?.engineRunning ? (
                      <button
                        type="button"
                        onClick={onStopEngine}
                        className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
                      >
                        {t("停止引擎", "Stop engine")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(kernelStatus?.engineStarting)}
                        onClick={onStartEngine}
                        className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-50"
                      >
                        {kernelStatus?.engineStarting
                          ? t("启动中...", "Starting...")
                          : t("启动引擎", "Start engine")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onRestartKernel}
                      className="codex-btn-ghost px-3 py-1.5 rounded-lg text-[12px] font-medium"
                    >
                      {t("重启内核", "Restart kernel")}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11.5px]">
                  <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                    <div className="text-[#989892]">{t("控制通道", "Control URL")}</div>
                    <div className="font-mono-code text-[#141413] mt-0.5 truncate">
                      {kernelConnUrl || "-"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                    <div className="text-[#989892]">{t("Agent Server", "Agent Server")}</div>
                    <div className="font-mono-code text-[#141413] mt-0.5 truncate">
                      {kernelStatus?.agentServerUrl || t("按需启动", "On demand")}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3 py-2">
                    <div className="text-[#989892]">{t("同步状态", "Synced state")}</div>
                    <div className="text-[#141413] mt-0.5">
                      {kernelStatus?.hasAuthToken ? t("已鉴权", "Authed") : t("未登录", "No auth")}
                      {" · "}
                      {kernelStatus?.hasLlmKey ? t("已配 Key", "Key set") : t("无 Key", "No key")}
                      {" · "}
                      {t(
                        `${kernelStatus?.activeTaskIds?.length ?? 0} 个任务`,
                        `${kernelStatus?.activeTaskIds?.length ?? 0} active`,
                      )}
                    </div>
                  </div>
                </div>

                {(kernelError || kernelStatus?.lastError) && (
                  <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[11.5px] text-[#B42318] break-all">
                    {kernelError || kernelStatus?.lastError}
                  </div>
                )}
              </div>

              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("OpenHands 编码引擎适配", "OpenHands Coding Engine Adapter")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "通过 HTTP / WebSocket 调度未改动的 OpenHands 实例，不侵入其源码",
                      "Dispatches unmodified OpenHands instances over HTTP / WebSocket",
                    )}
                  </p>
                </div>

              <label className="flex items-center justify-between rounded-lg border border-[#E8E8E5] bg-[#FAFAF9] px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-[12px] font-medium text-[#141413]">
                    {t("自动发现动态空闲端口", "Auto-discover dynamic free port")}
                  </div>
                  <div className="text-[11px] text-[#686864]">
                    {t(
                      "避免 Windows Hyper-V/WinNAT 保留 8000 端口导致的冲突",
                      "Avoids port 8000 conflicts reserved by Windows Hyper-V/WinNAT",
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.openhandsAutoPort}
                  onChange={(e) => update("openhandsAutoPort", e.target.checked)}
                  className="w-4 h-4 accent-[#141413]"
                />
              </label>

              <div>
                <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                  {t(
                    "外部 OpenHands 探测地址（可选，内置内核自动分配空闲端口）",
                    "External OpenHands Probe URL (optional; embedded kernel picks a free port)",
                  )}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={draft.openhandsBaseUrl}
                    onChange={(e) => {
                      update("openhandsBaseUrl", e.target.value);
                      setOhHealthMsg(null);
                    }}
                    className="flex-1 font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                  />
                  <button
                    type="button"
                    disabled={testingOh}
                    onClick={() =>
                      handleTestConnection("OpenHands", draft.openhandsBaseUrl)
                    }
                    className="codex-btn-ghost px-3.5 py-2 rounded-lg text-[12px] font-medium shrink-0 disabled:opacity-40"
                  >
                    {testingOh ? t("检测中...", "Testing...") : t("测试连接", "Test")}
                  </button>
                </div>
                {ohHealthMsg && (
                  <div
                    className={`mt-2 text-[11.5px] ${
                      ohHealthMsg.ok ? "text-[#15803D]" : "text-[#B42318]"
                    }`}
                  >
                    {ohHealthMsg.text}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#3F3F3C] mb-1">
                  {t(
                    "本地 SDK 源码路径（OH_AGENT_SERVER_LOCAL_PATH）",
                    "Local SDK Source Path (OH_AGENT_SERVER_LOCAL_PATH)",
                  )}
                </label>
                <input
                  type="text"
                  value={draft.openhandsLocalSdkPath}
                  onChange={(e) => update("openhandsLocalSdkPath", e.target.value)}
                  className="w-full font-mono-code rounded-lg border border-[#E2E2DF] px-3 py-2 text-[12px] focus:outline-none focus:border-[#141413]"
                />
              </div>

              <label className="flex items-center justify-between rounded-lg border border-[#E8E8E5] bg-[#FAFAF9] px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-[12px] font-medium text-[#141413]">
                    {t("同仓库并发互斥锁", "Per-repository concurrency lock")}
                  </div>
                  <div className="text-[11px] text-[#686864]">
                    {t(
                      "同一时间对同一 Git 仓库只执行 1 个编码任务，防止文件覆盖",
                      "Runs at most 1 coding task per Git repository at a time to prevent file conflicts",
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.repoConcurrencyLock}
                  onChange={(e) =>
                    update("repoConcurrencyLock", e.target.checked)
                  }
                  className="w-4 h-4 accent-[#141413]"
                />
              </label>
              </div>
            </div>
          )}

          {/* Departments & Agents Tab */}
          {activeTab === "plugins" && (
            <div className="space-y-4">
              {/* Card 1: Pure Organizational Departments & Teams */}
              <div className="codex-card p-5 space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-[13px] font-semibold text-[#141413]">
                      {t(
                        `部门与团队（${departments.length}）`,
                        `Departments & Teams (${departments.length})`,
                      )}
                    </h2>
                    <p className="text-[12px] text-[#686864] mt-0.5">
                      {t(
                        "纯组织架构划分，用于任务归属与协作视野，不绑定具体执行引擎。",
                        "Pure organizational structure for task ownership and collaboration; decoupled from execution engines.",
                      )}
                    </p>
                  </div>
                  {canManageDepartments ? (
                    <button
                      type="button"
                      onClick={onOpenPluginModal}
                      className="codex-btn-primary px-3 py-1.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 shrink-0"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>{t("管理部门与团队", "Manage departments")}</span>
                    </button>
                  ) : (
                    <span className="shrink-0 text-[11px] text-[#686864] bg-[#F4F4F2] border border-[#E5E5E1] px-2.5 py-1 rounded-full">
                      {t("仅 15688532358@163.com 可管理", "Admin only")}
                    </span>
                  )}
                </div>
                <div className="divide-y divide-[#EFEFED] border border-[#E8E8E5] rounded-xl overflow-hidden">
                  {departments.map((d) => (
                    <div
                      key={d.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#141413]">
                          {localizeDeptName(d.id, d.name, isEn)}
                        </div>
                        <div className="text-[11px] font-mono-code text-[#989892] truncate">
                          {d.id}
                          {d.description ? ` · ${d.description}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 2: Agent Plugins / Execution Engines */}
              <div className="codex-card p-5 space-y-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#141413]">
                    {t("Agent 插件 / 执行引擎", "Agent Plugins / Engines")}
                  </h2>
                  <p className="text-[12px] text-[#686864] mt-0.5">
                    {t(
                      "执行引擎在发起具体任务时按需选择，不与所属部门强绑定；以下仅列出当前已真实就绪的执行能力。",
                      "Execution engines are chosen per task rather than tied to departments. Only ready capabilities are listed below.",
                    )}
                  </p>
                </div>

                <div className="divide-y divide-[#EFEFED] border border-[#E8E8E5] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 flex items-start justify-between gap-3 bg-white">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-[#141413]">
                          {t("OpenHands 编码 Agent", "OpenHands Coding Agent")}
                        </span>
                        <span className="text-[10.5px] font-mono-code px-1.5 py-0.5 rounded-sm bg-[#F7F7F5] border border-[#E5E5E1] text-[#686864]">
                          openhands_coder
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[#686864] mt-0.5">
                        {t(
                          "通过内置无头 weave-kernel 调度；任务填写本地仓库绝对路径后自动入队执行改代码与测试。",
                          "Dispatched via embedded headless weave-kernel when a local repository path is provided.",
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]">
                      {t("已就绪", "Ready")}
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-start justify-between gap-3 bg-white">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-[#141413]">
                          {t("仅人工协作（不调自动 Agent）", "Manual Collaboration (No Agent)")}
                        </span>
                        <span className="text-[10.5px] font-mono-code px-1.5 py-0.5 rounded-sm bg-[#F7F7F5] border border-[#E5E5E1] text-[#686864]">
                          manual
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[#686864] mt-0.5">
                        {t(
                          "用于文档评审、需求流转与人工审批门禁，绝不入队至 weave-kernel。",
                          "For human review, approvals, and coordination; never queued to weave-kernel.",
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[#F4F4F2] border border-[#E5E5E1] text-[#3F3F3C]">
                      {t("已就绪", "Ready")}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#FAFAF9] border border-[#E8E8E5] px-3.5 py-2.5 text-[11.5px] text-[#686864]">
                  {t(
                    "规划中说明：其他 P2 领域 Agent（如文档撰写、客服工单等独立执行器）尚未接入上线，当前界面不展示未就绪的虚拟选项。",
                    "Note: Additional P2 domain agents are not yet enabled; unbuilt agents are intentionally omitted.",
                  )}
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </main>
  );
}
