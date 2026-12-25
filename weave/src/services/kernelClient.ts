import { invoke } from "@tauri-apps/api/core";
import { isEnglishLocale } from "./settingsStorage";
import { isTauriRuntime } from "./windowControls";

export interface KernelConnectionInfo {
  running: boolean;
  url: string | null;
  token: string;
  error: string | null;
  log_path?: string | null;
}

export interface KernelStatus {
  kernelOnline: boolean;
  engineRunning: boolean;
  engineStarting: boolean;
  agentServerUrl: string | null;
  sdkVersion: string | null;
  hasAuthToken: boolean;
  hasLlmKey: boolean;
  llmModel: string;
  activeTaskIds: string[];
  lastError: string | null;
}

export interface KernelConfigurePayload {
  weaveApiBase?: string;
  accessToken?: string;
  refreshToken?: string | null;
  clearAuth?: boolean;
  llmModel?: string;
  llmBaseUrl?: string;
  llmApiKey?: string;
  clearLlmApiKey?: boolean;
  sdkPath?: string;
  workspaceRoot?: string;
  repoConcurrencyLock?: boolean;
}

async function kernelRequest<T>(
  conn: KernelConnectionInfo,
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  if (!conn.url) {
    throw new Error(
      isEnglishLocale()
        ? "Local weave-kernel is not started"
        : "本地 weave-kernel 尚未启动",
    );
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 6000,
  );
  try {
    const res = await fetch(`${conn.url}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Weave-Kernel-Token": conn.token,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const json = (await res.json()) as {
      success?: boolean;
      data?: T;
      message?: string;
    };
    if (!res.ok || json.success === false) {
      throw new Error(
        json.message ||
          (isEnglishLocale()
            ? `Kernel request failed (${res.status})`
            : `内核请求失败 (${res.status})`),
      );
    }
    return (json.data ?? (json as unknown as T));
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function ensureKernelStarted(
  workspaceRoot?: string,
): Promise<KernelConnectionInfo> {
  if (!isTauriRuntime()) {
    return { running: false, url: null, token: "", error: null };
  }
  return invoke<KernelConnectionInfo>("ensure_kernel_started", {
    workspaceRoot: workspaceRoot ?? null,
  });
}

export async function restartKernelProcess(
  workspaceRoot?: string,
): Promise<KernelConnectionInfo> {
  if (!isTauriRuntime()) {
    return {
      running: false,
      url: null,
      token: "",
      error: isEnglishLocale()
        ? "Restarting the embedded kernel is only supported in the desktop app"
        : "仅桌面客户端支持重启内置内核",
    };
  }
  return invoke<KernelConnectionInfo>("restart_kernel", {
    workspaceRoot: workspaceRoot ?? null,
  });
}

export async function fetchKernelStatus(
  conn: KernelConnectionInfo,
): Promise<KernelStatus> {
  return kernelRequest<KernelStatus>(conn, "/status", { method: "GET" });
}

export async function configureKernel(
  conn: KernelConnectionInfo,
  payload: KernelConfigurePayload,
): Promise<KernelStatus> {
  return kernelRequest<KernelStatus>(conn, "/configure", {
    method: "POST",
    body: payload,
  });
}

export async function startKernelEngine(
  conn: KernelConnectionInfo,
): Promise<KernelStatus> {
  return kernelRequest<KernelStatus>(conn, "/start-engine", {
    method: "POST",
    timeoutMs: 10000,
  });
}

export async function stopKernelEngine(
  conn: KernelConnectionInfo,
): Promise<KernelStatus> {
  return kernelRequest<KernelStatus>(conn, "/stop-engine", {
    method: "POST",
    timeoutMs: 10000,
  });
}

export async function stopKernelProcess(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("stop_kernel");
}

export async function kernelTaskAction(
  conn: KernelConnectionInfo,
  action: "pause" | "resume" | "interrupt",
  taskId: string,
): Promise<KernelStatus> {
  return kernelRequest<KernelStatus>(
    conn,
    `/tasks/${action}/${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

export async function wakeKernel(
  conn: KernelConnectionInfo,
): Promise<KernelStatus | null> {
  if (!conn.running || !conn.url) return null;
  return kernelRequest<KernelStatus>(conn, "/wake", {
    method: "POST",
    timeoutMs: 3000,
  });
}

export async function sendFollowup(
  conn: KernelConnectionInfo,
  taskId: string,
  message: string,
  imageUrls?: string[],
): Promise<KernelStatus> {
  const validImageUrls = Array.isArray(imageUrls)
    ? imageUrls.filter((u) => typeof u === "string" && u.length > 0)
    : [];
  const body =
    validImageUrls.length > 0
      ? { message, imageUrls: validImageUrls }
      : { message };
  return kernelRequest<KernelStatus>(
    conn,
    `/tasks/followup/${encodeURIComponent(taskId)}`,
    {
      method: "POST",
      body,
    },
  );
}

export const kernelClient = {
  ensureKernelStarted,
  restartKernelProcess,
  stopKernelProcess,
  fetchKernelStatus,
  configureKernel,
  startKernelEngine,
  stopKernelEngine,
  kernelTaskAction,
  wakeKernel,
  sendFollowup,
};
