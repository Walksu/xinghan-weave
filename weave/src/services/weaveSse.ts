import {
  clearToken,
  ensureRenewedAccessToken,
  getSavedRefreshToken,
  normalizeBaseUrl,
} from "./wanhuanAuth";

export type WeaveSseEventType =
  | "task"
  | "approval"
  | "phase"
  | "feedback"
  | "message"
  | "deletion"
  | "dept_plugin";

export interface WeaveSseEvent {
  type: WeaveSseEventType | (string & {});
  action: string;
  entityId: string;
  taskId?: string | null;
  deptId?: string | null;
  ts: string;
  id?: string;
  [key: string]: unknown;
}

export interface WeaveSseOptions {
  baseUrl: string;
  getToken: () => string | null;
  onEvent: (evt: WeaveSseEvent) => void;
  onReconnect?: () => void;
  onAuthExpired?: () => void;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
  backoffMs?: number[];
}

export interface WeaveSseHandle {
  stop: () => void;
}

const DEFAULT_IDLE_TIMEOUT_MS = 55_000;
const DEFAULT_BACKOFF_MS = [1000, 2000, 4000, 8000, 15000, 30000];

export function startWeaveSseStream(options: WeaveSseOptions): WeaveSseHandle {
  const base = normalizeBaseUrl(options.baseUrl);
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const backoffSteps =
    options.backoffMs && options.backoffMs.length > 0
      ? options.backoffMs
      : DEFAULT_BACKOFF_MS;

  const controller = new AbortController();
  let stopped = Boolean(options.signal?.aborted);
  let activeAttemptController: AbortController | null = null;
  let activeWatchdogTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let activeSleepTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let resolveSleep: (() => void) | null = null;

  const clearWatchdog = () => {
    if (activeWatchdogTimer !== null) {
      globalThis.clearTimeout(activeWatchdogTimer);
      activeWatchdogTimer = null;
    }
  };

  const clearSleep = () => {
    if (activeSleepTimer !== null) {
      globalThis.clearTimeout(activeSleepTimer);
      activeSleepTimer = null;
    }
    if (resolveSleep) {
      const done = resolveSleep;
      resolveSleep = null;
      done();
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearWatchdog();
    clearSleep();
    if (activeAttemptController && !activeAttemptController.signal.aborted) {
      activeAttemptController.abort();
    }
    if (!controller.signal.aborted) {
      controller.abort();
    }
  };

  if (stopped) {
    if (!controller.signal.aborted) {
      controller.abort();
    }
    return { stop };
  }

  const onExternalAbort = () => {
    stop();
  };
  if (options.signal) {
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const sleep = (ms: number): Promise<void> => {
    if (stopped || controller.signal.aborted || ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      resolveSleep = resolve;
      activeSleepTimer = globalThis.setTimeout(() => {
        activeSleepTimer = null;
        if (resolveSleep === resolve) {
          resolveSleep = null;
        }
        resolve();
      }, ms);
    });
  };

  const runLoop = async () => {
    let backoffIndex = 0;
    let overrideToken: string | null = null;
    let lastEventId = "";
    let retryHintMs: number | null = null;

    const nextBackoffMs = (): number => {
      const delay = backoffSteps[Math.min(backoffIndex, backoffSteps.length - 1)];
      if (backoffIndex < backoffSteps.length - 1) {
        backoffIndex += 1;
      }
      return delay;
    };

    try {
      while (!stopped && !controller.signal.aborted) {
        let token = overrideToken ?? options.getToken();
        overrideToken = null;

        if (!token) {
          if (getSavedRefreshToken()) {
            token = await ensureRenewedAccessToken(base);
          }
          if (stopped || controller.signal.aborted) break;
          if (!token) {
            if (!getSavedRefreshToken()) {
              try {
                options.onAuthExpired?.();
              } catch {
                // Ignore callback errors
              }
              stop();
              break;
            }
            await sleep(nextBackoffMs());
            continue;
          }
        }

        const attemptController = new AbortController();
        activeAttemptController = attemptController;
        const resetWatchdog = () => {
          clearWatchdog();
          if (stopped || attemptController.signal.aborted) return;
          activeWatchdogTimer = globalThis.setTimeout(() => {
            activeWatchdogTimer = null;
            if (!attemptController.signal.aborted) {
              attemptController.abort();
            }
          }, idleTimeoutMs);
        };

        let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

        try {
          resetWatchdog();
          const headers: Record<string, string> = {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
            "Cache-Control": "no-cache",
          };
          if (lastEventId) {
            headers["Last-Event-ID"] = lastEventId;
          }

          const res = await fetch(`${base}/api/weave/events/stream`, {
            method: "GET",
            headers,
            signal: attemptController.signal,
          });

          if (stopped || controller.signal.aborted) break;

          if (res.status === 403) {
            clearWatchdog();
            clearToken();
            try {
              options.onAuthExpired?.();
            } catch {
              // Ignore callback errors
            }
            stop();
            break;
          }

          if (res.status === 401 || res.status === 422) {
            clearWatchdog();
            const renewed = await ensureRenewedAccessToken(base);
            if (stopped || controller.signal.aborted) break;
            if (renewed) {
              overrideToken = renewed;
              backoffIndex = 0;
              continue;
            }
            if (!getSavedRefreshToken()) {
              try {
                options.onAuthExpired?.();
              } catch {
                // Ignore callback errors
              }
              stop();
              break;
            }
            await sleep(nextBackoffMs());
            continue;
          }

          if (!res.ok || !res.body) {
            clearWatchdog();
            await sleep(nextBackoffMs());
            continue;
          }

          resetWatchdog();
          try {
            options.onReconnect?.();
          } catch {
            // Ignore callback errors
          }

          reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let lineBuffer = "";
          let pendingCR = false;
          let eventType = "";
          let eventId = "";
          let dataLines: string[] = [];

          const dispatchFrame = () => {
            if (dataLines.length === 0) {
              eventType = "";
              eventId = "";
              return;
            }
            const rawData = dataLines.join("\n");
            const curEventType = eventType;
            const curEventId = eventId;
            dataLines = [];
            eventType = "";
            eventId = "";

            let parsed: unknown;
            try {
              parsed = JSON.parse(rawData);
            } catch {
              return;
            }
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              return;
            }
            const obj = parsed as Record<string, unknown>;
            const resolvedType =
              typeof obj.type === "string" && obj.type ? obj.type : curEventType;
            if (!resolvedType) return;

            const evt: WeaveSseEvent = {
              ...obj,
              type: resolvedType,
              action: typeof obj.action === "string" ? obj.action : "",
              entityId: typeof obj.entityId === "string" ? obj.entityId : "",
              taskId:
                typeof obj.taskId === "string" || obj.taskId === null
                  ? obj.taskId
                  : undefined,
              deptId:
                typeof obj.deptId === "string" || obj.deptId === null
                  ? obj.deptId
                  : undefined,
              ts: typeof obj.ts === "string" ? obj.ts : "",
              ...(curEventId ? { id: curEventId } : {}),
            };
            try {
              options.onEvent(evt);
            } catch {
              // Keep stream alive if listener throws
            }
          };

          const processLine = (line: string) => {
            if (line === "") {
              dispatchFrame();
              return;
            }
            if (line.startsWith(":")) {
              // SSE heartbeat / comment line (e.g. ": ping", ": connected")
              return;
            }
            const colonIdx = line.indexOf(":");
            const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
            let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
            if (value.startsWith(" ")) {
              value = value.slice(1);
            }
            if (field === "data") {
              dataLines.push(value);
            } else if (field === "event") {
              eventType = value;
            } else if (field === "id") {
              if (!value.includes("\0")) {
                eventId = value;
                lastEventId = value;
              }
            } else if (field === "retry") {
              if (/^\d+$/.test(value)) {
                const parsedRetry = Number.parseInt(value, 10);
                if (Number.isFinite(parsedRetry) && parsedRetry >= 0) {
                  retryHintMs = parsedRetry;
                }
              }
            }
          };

          const feedText = (chunkText: string) => {
            if (!chunkText) return;
            let text = chunkText;
            if (pendingCR) {
              pendingCR = false;
              if (text.startsWith("\n")) {
                text = text.slice(1);
              }
            }
            if (!text) return;
            if (text.endsWith("\r")) {
              pendingCR = true;
            }
            const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
            lineBuffer += normalized;

            let nlIdx = lineBuffer.indexOf("\n");
            while (nlIdx !== -1) {
              const line = lineBuffer.slice(0, nlIdx);
              lineBuffer = lineBuffer.slice(nlIdx + 1);
              processLine(line);
              nlIdx = lineBuffer.indexOf("\n");
            }
          };

          while (!stopped && !controller.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) {
              const tail = decoder.decode();
              if (tail) {
                feedText(tail);
              }
              break;
            }
            if (value && value.byteLength > 0) {
              backoffIndex = 0;
              resetWatchdog();
              const decoded = decoder.decode(value, { stream: true });
              if (decoded) {
                feedText(decoded);
              }
            }
          }
        } catch {
          if (stopped || controller.signal.aborted) {
            break;
          }
        } finally {
          clearWatchdog();
          if (activeAttemptController === attemptController) {
            activeAttemptController = null;
          }
          if (reader) {
            try {
              await reader.cancel();
            } catch {
              // Ignore reader cancel error
            }
          }
        }

        if (stopped || controller.signal.aborted) break;
        const delayMs = nextBackoffMs();
        void retryHintMs;
        await sleep(delayMs);
      }
    } finally {
      clearWatchdog();
      clearSleep();
      if (options.signal) {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  };

  void runLoop();
  return { stop };
}
