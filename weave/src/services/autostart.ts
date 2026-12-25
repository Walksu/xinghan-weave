import { isEnglishLocale } from "./settingsStorage";
import { isTauriRuntime } from "./windowControls";

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("get_autostart_enabled");
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    throw new Error(
      isEnglishLocale()
        ? "Launch at startup is only supported in the desktop app"
        : "仅桌面客户端支持开机自启动",
    );
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<boolean>("set_autostart_enabled", { enabled });
}
