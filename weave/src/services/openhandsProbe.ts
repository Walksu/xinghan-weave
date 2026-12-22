/**
 * Lightweight local OpenHands connectivity probe.
 * Uses no-cors fetch with a short timeout so any listening localhost server resolves cleanly.
 */
export async function probeOpenHands(
  baseUrl: string,
  timeoutMs = 1800,
): Promise<boolean> {
  const url = baseUrl.trim().replace(/\/+$/, "");
  if (!url) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
