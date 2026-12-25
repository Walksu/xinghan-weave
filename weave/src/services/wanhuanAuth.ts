import type { Member, WanhuanMemberDto } from "../types/weave";
import { isEnglishLocale } from "./settingsStorage";

const TOKEN_STORAGE_KEY = "xinghan_weave_jwt_token_v1";
const REFRESH_TOKEN_STORAGE_KEY = "xinghan_weave_refresh_token_v1";

export interface AuthTokenSnapshot {
  token: string | null;
  refreshToken: string | null;
}

type AuthTokenListener = (snapshot: AuthTokenSnapshot) => void;
const authTokenListeners = new Set<AuthTokenListener>();

function notifyTokenListeners(snapshot: AuthTokenSnapshot): void {
  for (const listener of authTokenListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeAuthTokens(listener: AuthTokenListener): () => void {
  authTokenListeners.add(listener);
  return () => {
    authTokenListeners.delete(listener);
  };
}

const AVATAR_PALETTE = [
  { bg: "#EFE6D5", text: "#6B532B" },
  { bg: "#F5E2DE", text: "#7C3F38" },
  { bg: "#E6E6F2", text: "#4A4C7C" },
  { bg: "#E3EBE5", text: "#3C5E48" },
  { bg: "#E4E8EE", text: "#3D4F66" },
];

export function mapWanhuanMember(dto: WanhuanMemberDto, index = 0): Member {
  const tone = AVATAR_PALETTE[index % AVATAR_PALETTE.length];
  const roleParts = [dto.department, dto.position_title].filter(Boolean);
  return {
    id: dto.id,
    name: dto.name,
    shortName: dto.short_name || dto.name.slice(0, 1) || "U",
    role:
      roleParts.length > 0
        ? roleParts.join(" · ")
        : isEnglishLocale()
          ? "Member"
          : "内部成员",
    deptId: "cross_domain",
    avatarBg: tone.bg,
    avatarText: tone.text,
  };
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function getSavedToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getSavedRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  notifyTokenListeners({ token, refreshToken: null });
}

export function saveTokens(accessToken: string, refreshToken?: string | null): void {
  const normalizedRefresh = refreshToken?.trim() || null;
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
    if (normalizedRefresh) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, normalizedRefresh);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  notifyTokenListeners({ token: accessToken, refreshToken: normalizedRefresh });
}

export function clearToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  notifyTokenListeners({ token: null, refreshToken: null });
}

export class ApiAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function checkBackendHealth(baseUrl: string): Promise<{ ok: boolean; status?: string; error?: string }> {
  const base = normalizeBaseUrl(baseUrl);
  try {
    const res = await fetch(`${base}/api/health`, { method: "GET" });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const json = (await res.json()) as { success?: boolean; status?: string };
    return { ok: Boolean(json.success), status: json.status };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : isEnglishLocale()
            ? "Unable to connect to server"
            : "无法连接到服务器",
    };
  }
}

export async function loginWithWanhuan(
  baseUrl: string,
  email: string,
  password: string,
): Promise<{ token: string; me: WanhuanMemberDto }> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  let payload: {
    success?: boolean;
    message?: string;
    data?: { access_token?: string };
  } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON error
  }

  if (!res.ok || !payload.success || !payload.data?.access_token) {
    throw new Error(
      payload.message ||
        (isEnglishLocale()
          ? `Sign in failed (HTTP ${res.status})`
          : `登录失败（HTTP ${res.status}）`),
    );
  }

  const token = payload.data.access_token;
  const me = await fetchWanhuanMe(base, token);
  saveToken(token);
  return { token, me };
}

export async function fetchWanhuanMe(
  baseUrl: string,
  token: string,
): Promise<WanhuanMemberDto> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/weave/me`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = (await res.json()) as {
    success?: boolean;
    message?: string;
    data?: WanhuanMemberDto;
  };
  if (!res.ok || !payload.success || !payload.data) {
    throw new ApiAuthError(
      payload.message ||
        (isEnglishLocale()
          ? `Failed to fetch profile (HTTP ${res.status})`
          : `获取账号信息失败（HTTP ${res.status}）`),
      res.status,
    );
  }
  return payload.data;
}

export async function fetchWanhuanMembers(
  baseUrl: string,
  token: string,
): Promise<WanhuanMemberDto[]> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/weave/members`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = (await res.json()) as {
    success?: boolean;
    message?: string;
    data?: WanhuanMemberDto[];
  };
  if (!res.ok || !payload.success || !Array.isArray(payload.data)) {
    throw new ApiAuthError(
      payload.message ||
        (isEnglishLocale()
          ? `Failed to fetch members (HTTP ${res.status})`
          : `获取成员列表失败（HTTP ${res.status}）`),
      res.status,
    );
  }
  return payload.data;
}

export async function refreshWanhuanSession(
  baseUrl: string,
  refreshToken: string,
): Promise<{ token: string; refreshToken: string; me: WanhuanMemberDto }> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/weave/oauth/refresh`, {
    method: "POST",
    headers: { Authorization: `Bearer ${refreshToken}` },
  });
  let payload: {
    success?: boolean;
    message?: string;
    data?: {
      access_token?: string;
      refresh_token?: string;
      user?: WanhuanMemberDto;
    };
  } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }
  if (
    !res.ok ||
    !payload.success ||
    !payload.data?.access_token ||
    !payload.data?.refresh_token ||
    !payload.data?.user
  ) {
    throw new ApiAuthError(
      payload.message ||
        (isEnglishLocale()
          ? `Session refresh failed (HTTP ${res.status})`
          : `登录态续期失败（HTTP ${res.status}）`),
      res.status,
    );
  }
  saveTokens(payload.data.access_token, payload.data.refresh_token);
  return {
    token: payload.data.access_token,
    refreshToken: payload.data.refresh_token,
    me: payload.data.user,
  };
}

function generateAuthState(): string {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function exchangeWanhuanOAuthCode(
  baseUrl: string,
  code: string,
  redirectUri: string,
  state: string,
): Promise<{ token: string; me: WanhuanMemberDto }> {
  const base = normalizeBaseUrl(baseUrl);
  const res = await fetch(`${base}/api/weave/oauth/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      redirect_uri: redirectUri,
      state,
    }),
  });
  let payload: {
    success?: boolean;
    message?: string;
    data?: {
      access_token?: string;
      refresh_token?: string;
      user?: WanhuanMemberDto;
    };
  } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }
  if (!res.ok || !payload.success || !payload.data?.access_token || !payload.data?.user) {
    throw new Error(
      payload.message ||
        (isEnglishLocale()
          ? `OAuth code exchange failed (HTTP ${res.status})`
          : `授权码换取登录态失败（HTTP ${res.status}）`),
    );
  }
  saveTokens(payload.data.access_token, payload.data.refresh_token);
  return {
    token: payload.data.access_token,
    me: payload.data.user,
  };
}

interface TauriBrowserAuthResult {
  code: string;
  state: string;
  redirect_uri: string;
}

export async function startBrowserOAuthLogin(
  baseUrl: string,
): Promise<{ token: string; me: WanhuanMemberDto }> {
  const base = normalizeBaseUrl(baseUrl);
  const state = generateAuthState();
  const authPageUrl = `${base}/weave/authorize`;

  const { invoke } = await import("@tauri-apps/api/core");
  const callback = await invoke<TauriBrowserAuthResult>("start_browser_auth", {
    authPageUrl,
    state,
  });

  return exchangeWanhuanOAuthCode(
    base,
    callback.code,
    callback.redirect_uri,
    callback.state,
  );
}

export async function cancelBrowserOAuthLogin(): Promise<void> {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_browser_auth");
  } catch {
    // Ignore outside Tauri runtime
  }
}

let inFlightRefresh: Promise<string | null> | null = null;

export async function ensureRenewedAccessToken(baseUrl: string): Promise<string | null> {
  const refresh = getSavedRefreshToken();
  if (!refresh) return null;
  if (!inFlightRefresh) {
    inFlightRefresh = refreshWanhuanSession(baseUrl, refresh)
      .then((res) => res.token)
      .catch((err) => {
        if (
          err instanceof ApiAuthError &&
          (err.status === 401 || err.status === 403 || err.status === 422)
        ) {
          clearToken();
        }
        return null;
      })
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

/**
 * Authenticated JSON fetch against XUANSHU /api/weave/* endpoints.
 * Automatically performs single-flight rolling refresh_token renewal on 401/422.
 */
export async function authorizedJsonFetch<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const base = normalizeBaseUrl(baseUrl);
  const execute = async (token: string | null) => {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(`${base}${path}`, { ...init, headers });
  };

  let token = getSavedToken();
  if (!token && getSavedRefreshToken()) {
    token = await ensureRenewedAccessToken(base);
  }
  if (!token) {
    throw new ApiAuthError(
      isEnglishLocale()
        ? "Not signed in or session expired"
        : "未登录或登录态已失效",
      401,
    );
  }

  let res = await execute(token);
  if ((res.status === 401 || res.status === 422) && getSavedRefreshToken()) {
    const renewed = await ensureRenewedAccessToken(base);
    if (renewed) {
      res = await execute(renewed);
    }
  }

  let payload: { success?: boolean; message?: string; data?: T } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok || !payload.success || payload.data === undefined) {
    throw new ApiAuthError(
      payload.message ||
        (isEnglishLocale()
          ? `Request failed (HTTP ${res.status})`
          : `请求失败（HTTP ${res.status}）`),
      res.status,
    );
  }
  return payload.data;
}
