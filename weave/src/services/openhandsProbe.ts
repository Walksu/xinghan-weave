/**
 * Lightweight local HTTP connectivity probe.
 * Uses no-cors fetch with a short timeout so any listening localhost server resolves cleanly.
 */
export async function probeLocalEndpoint(
  baseUrl: string,
  timeoutMs = 1800,
): Promise<{ ok: boolean; error?: string }> {
  const url = baseUrl.trim().replace(/\/+$/, "");
  if (!url) return { ok: false, error: "URL is empty" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "URL 格式无效" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "仅支持 http:// 或 https://" };
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "连接超时" };
    }
    return { ok: false, error: "端口未监听或无法连接" };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export async function probeOpenHands(
  baseUrl: string,
  timeoutMs = 1800,
): Promise<boolean> {
  const res = await probeLocalEndpoint(baseUrl, timeoutMs);
  return res.ok;
}
