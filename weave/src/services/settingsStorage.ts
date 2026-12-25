import type { WeaveSettings } from "../types/weave";

const STORAGE_KEY = "xinghan_weave_settings_v1";

export const DEFAULT_SETTINGS: WeaveSettings = {
  theme: "light",
  autoStart: false,
  userName: "",
  userRole: "",
  workspaceRoot: "D:\\万寰\\星瀚科技\\集团自动agent系统",
  desktopNotifications: true,
  language: "zh-CN",

  wanhuanApiBaseUrl: "https://122.51.249.16",

  defaultModelRoute: "auto",
  llmModel: "openai/deepseek-chat",
  llmBaseUrl: "https://api.deepseek.com/v1",
  llmApiKey: "",
  aixdecisionEnabled: true,
  aixdecisionUrl: "http://127.0.0.1:8090",

  openhandsAutoPort: true,
  openhandsBaseUrl: "http://localhost:47723",
  openhandsLocalSdkPath:
    "D:\\万寰\\星瀚科技\\集团自动agent系统\\software-agent-sdk-main",
  repoConcurrencyLock: true,
};

export function loadSettings(): WeaveSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<WeaveSettings>;
    const merged: WeaveSettings = { ...DEFAULT_SETTINGS, ...parsed };
    // Migrate legacy default HTTP backend URL to HTTPS automatically
    if (merged.wanhuanApiBaseUrl.trim().replace(/\/+$/, "") === "http://122.51.249.16") {
      merged.wanhuanApiBaseUrl = "https://122.51.249.16";
      persistSettings(merged);
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function persistSettings(settings: WeaveSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function clearPersistedSettings(): WeaveSettings {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return { ...DEFAULT_SETTINGS };
}

export function isEnglishLocale(): boolean {
  try {
    if (
      typeof document !== "undefined" &&
      document.documentElement?.lang === "en-US"
    ) {
      return true;
    }
    if (
      typeof document !== "undefined" &&
      document.documentElement?.lang === "zh-CN"
    ) {
      return false;
    }
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WeaveSettings>;
        return parsed.language === "en-US";
      }
    }
  } catch {
    // Ignore storage/DOM access errors
  }
  return false;
}
