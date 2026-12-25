import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_DEPARTMENTS } from "../data/catalog";
import { getAutostartEnabled, setAutostartEnabled } from "../services/autostart";
import {
  configureKernel,
  ensureKernelStarted,
  fetchKernelStatus,
  kernelTaskAction,
  restartKernelProcess,
  sendFollowup,
  startKernelEngine,
  stopKernelEngine,
  wakeKernel,
  type KernelConnectionInfo,
  type KernelStatus,
} from "../services/kernelClient";
import { probeOpenHands } from "../services/openhandsProbe";
import {
  clearPersistedSettings,
  loadSettings,
  persistSettings,
} from "../services/settingsStorage";
import { applyTheme, subscribeSystemTheme } from "../services/theme";
import {
  ApiAuthError,
  clearToken,
  fetchWanhuanMe,
  fetchWanhuanMembers,
  getSavedRefreshToken,
  getSavedToken,
  loginWithWanhuan,
  mapWanhuanMember,
  refreshWanhuanSession,
  startBrowserOAuthLogin,
  subscribeAuthTokens,
} from "../services/wanhuanAuth";
import {
  createWeaveDeptPlugin,
  createWeaveTask,
  decideWeaveApproval,
  deleteWeaveDeptPlugin,
  deleteWeaveTask,
  fetchWeaveDeptPlugins,
  fetchWeaveTaskMessages,
  sendWeaveTaskFeedback,
  syncWeaveDelta,
  updateWeaveDeptPlugin,
  updateWeaveTask,
} from "../services/weaveApi";
import {
  clearWorkspaceCache,
  loadWorkspaceCache,
  mergeSyncDelta,
  saveWorkspaceCache,
  type WorkspaceCacheSnapshot,
} from "../services/weaveCache";
import { startWeaveSseStream } from "../services/weaveSse";
import type {
  ActiveView,
  AgentAttachmentInput,
  AgentComposerMeta,
  ApprovalItem,
  CreateTaskInput,
  Department,
  DepartmentPluginInput,
  Member,
  TaskVisibility,
  ThemeMode,
  WanhuanMemberDto,
  WeaveMessage,
  WeaveSettings,
  WeaveTask,
} from "../types/weave";

function buildGuestUser(language: "zh-CN" | "en-US"): Member {
  const isEn = language === "en-US";
  return {
    id: "__guest__",
    name: isEn ? "Not signed in" : "未登录",
    shortName: isEn ? "?" : "登",
    role: isEn ? "Sign in to Wanhuan / Xinghan" : "请登录万寰 / 星瀚账号",
    deptId: "cross_domain",
    avatarBg: "#ECECE9",
    avatarText: "#686864",
  };
}

export interface FeedbackDispatchPlan {
  isOpenHandsExec: boolean;
  canDirectFollowup: boolean;
  shouldRequeue: boolean;
}

export function computeFeedbackDispatchPlan(params: {
  agentType?: string | null;
  repoPath?: string | null;
  executionState?: string | null;
  ohConversationId?: string | null;
  isKernelOnline: boolean;
}): FeedbackDispatchPlan {
  const isOpenHandsExec =
    params.agentType === "openhands_coder" &&
    Boolean(params.repoPath?.trim());
  const execState = params.executionState ?? "";
  const isAwaitingIntake = execState === "awaiting_intake";
  const isAlreadyQueued = execState === "queued";
  const hasConv = Boolean(params.ohConversationId?.trim());
  const isIdleOrTerminal =
    !execState ||
    ["idle", "awaiting_review", "completed", "needs_intervention"].includes(
      execState,
    );

  const canDirectFollowup =
    isOpenHandsExec &&
    !isAwaitingIntake &&
    !isAlreadyQueued &&
    params.isKernelOnline &&
    hasConv;

  const shouldRequeue =
    isOpenHandsExec &&
    !isAwaitingIntake &&
    !canDirectFollowup &&
    (!params.isKernelOnline || isIdleOrTerminal);

  return {
    isOpenHandsExec,
    canDirectFollowup,
    shouldRequeue,
  };
}

export function buildFeedbackPromptWithAttachments(
  text: string,
  attachments: AgentAttachmentInput[],
): string {
  let textWithSnippets = text.trim();

  for (const att of attachments) {
    if (typeof att.textSnippet === "string" && att.textSnippet.length > 0) {
      const snippetBlock = `[Attached file: ${att.name}]\n\`\`\`\n${att.textSnippet}\n\`\`\``;
      textWithSnippets = textWithSnippets
        ? `${textWithSnippets}\n\n${snippetBlock}`
        : snippetBlock;
    } else if (!att.isImage || att.uploadAsFile) {
      const label = att.isImage ? "Attached file" : "Attached binary file";
      const fileNote = `[${label}: ${att.name} (${att.size} bytes)]`;
      textWithSnippets = textWithSnippets
        ? `${textWithSnippets}\n${fileNote}`
        : fileNote;
    }
  }

  if (!textWithSnippets && attachments.length > 0) {
    textWithSnippets = `[Attached ${attachments.length} file(s)]`;
  }
  return textWithSnippets;
}

function buildMappedMembers(
  me: WanhuanMemberDto,
  list: WanhuanMemberDto[],
): Member[] {
  const source = list.some((item) => item.id === me.id) ? list : [me, ...list];
  return source.map((dto, idx) => mapWanhuanMember(dto, idx));
}

export function resolveOpenhandsOnline(
  status: Pick<KernelStatus, "engineRunning" | "kernelOnline">,
): boolean {
  return Boolean(status.engineRunning);
}

export function buildLlmKeyConfigurePatch(
  prevKey: string,
  nextKey: string,
): { llmApiKey?: string; clearLlmApiKey?: boolean } {
  const trimmedNext = nextKey.trim();
  if (trimmedNext) {
    return { llmApiKey: trimmedNext };
  }
  if (prevKey.trim().length > 0) {
    return { clearLlmApiKey: true };
  }
  return {};
}

export function useWeaveStore() {
  const [members, setMembers] = useState<Member[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isRefreshingMembers, setIsRefreshingMembers] = useState<boolean>(false);
  const [isSyncingData, setIsSyncingData] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [autostartEnabled, setAutostartState] = useState<boolean>(false);
  const [openhandsOnline, setOpenhandsOnline] = useState<boolean | null>(null);
  const [kernelConn, setKernelConn] = useState<KernelConnectionInfo | null>(null);
  const [kernelStatus, setKernelStatus] = useState<KernelStatus | null>(null);
  const [kernelError, setKernelError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>("all");
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [selectedPhaseIndex, setSelectedPhaseIndex] = useState<number>(0);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [rejectingApprovalId, setRejectingApprovalId] = useState<string | null>(null);

  const [departments, setDepartments] = useState<Department[]>(() =>
    DEFAULT_DEPARTMENTS.map((d) => ({ ...d })),
  );
  const [canManageDepartments, setCanManageDepartments] = useState<boolean>(false);
  const [tasks, setTasks] = useState<WeaveTask[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [messagesByTask, setMessagesByTask] = useState<Record<string, WeaveMessage[]>>({});
  const [isLoadingMessages, setIsLoadingMessages] = useState<boolean>(false);
  const [settings, setSettings] = useState<WeaveSettings>(() => loadSettings());
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const selectedTaskIdRef = useRef<string>("");
  const messagesRequestIdRef = useRef<number>(0);
  const latestMsgReqByTaskRef = useRef<Map<string, number>>(new Map());
  const nonSilentMsgLoadingCountRef = useRef<number>(0);

  const toastTimerRef = useRef<number | null>(null);
  const initialBaseUrlRef = useRef<string>(settings.wanhuanApiBaseUrl);
  const initialWorkspaceRootRef = useRef<string>(settings.workspaceRoot);
  const syncCursorRef = useRef<string | null>(null);
  const cacheSnapshotRef = useRef<WorkspaceCacheSnapshot | null>(null);
  const currentUserIdRef = useRef<string>("");
  const kernelConnRef = useRef<KernelConnectionInfo | null>(null);
  const isAuthenticatedRef = useRef<boolean>(false);
  const authTokenRef = useRef<string | null>(authToken);
  const languageRef = useRef<"zh-CN" | "en-US">(settings.language);
  const prevLlmApiKeyRef = useRef<string>(settings.llmApiKey.trim());
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const syncPendingRef = useRef<{
    baseUrl: string;
    silent: boolean;
    forceFull: boolean;
    userId?: string;
  } | null>(null);
  const syncGenerationRef = useRef<number>(0);

  useEffect(() => {
    kernelConnRef.current = kernelConn;
  }, [kernelConn]);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    languageRef.current = settings.language;
  }, [settings.language]);

  useEffect(() => {
    return subscribeAuthTokens(({ token }) => {
      if (token) {
        authTokenRef.current = token;
        setAuthToken((prev) => (prev === token ? prev : token));
      } else if (isAuthenticatedRef.current) {
        authTokenRef.current = null;
        setAuthToken(null);
      }
    });
  }, []);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    selectedTaskIdRef.current = selectedTaskId;
  }, [selectedTaskId]);

  const refreshTaskMessages = useCallback(
    async (baseUrl: string, taskId: string, opts: { silent?: boolean } = {}) => {
      if (!taskId || !isAuthenticatedRef.current) return;
      const reqId = ++messagesRequestIdRef.current;
      latestMsgReqByTaskRef.current.set(taskId, reqId);
      const capturedGen = syncGenerationRef.current;
      const isNonSilent = !opts.silent;
      if (isNonSilent) {
        nonSilentMsgLoadingCountRef.current += 1;
        setIsLoadingMessages(true);
      }
      try {
        const collected: WeaveMessage[] = [];
        let afterId: number | undefined;
        const seenCursors = new Set<number>();
        for (let page = 0; page < 10; page += 1) {
          const res = await fetchWeaveTaskMessages(baseUrl, taskId, {
            afterId,
            limit: 500,
          });
          if (
            syncGenerationRef.current !== capturedGen ||
            !isAuthenticatedRef.current ||
            latestMsgReqByTaskRef.current.get(taskId) !== reqId
          ) {
            return;
          }
          if (Array.isArray(res.items) && res.items.length > 0) {
            collected.push(...res.items);
          }
          if (
            !res.hasMore ||
            typeof res.lastId !== "number" ||
            seenCursors.has(res.lastId)
          ) {
            break;
          }
          seenCursors.add(res.lastId);
          afterId = res.lastId;
        }
        setMessagesByTask((prev) => ({
          ...prev,
          [taskId]: collected,
        }));
      } catch {
        // Keep existing cached thread on transient error
      } finally {
        if (isNonSilent && syncGenerationRef.current === capturedGen) {
          nonSilentMsgLoadingCountRef.current = Math.max(
            0,
            nonSilentMsgLoadingCountRef.current - 1,
          );
          if (nonSilentMsgLoadingCountRef.current === 0) {
            setIsLoadingMessages(false);
          }
        }
      }
    },
    [],
  );

  // Sync actual OS autostart registry state on mount
  useEffect(() => {
    getAutostartEnabled().then((enabled) => {
      setAutostartState(enabled);
      setSettings((prev) =>
        prev.autoStart === enabled ? prev : { ...prev, autoStart: enabled },
      );
    });
  }, []);

  const refreshDeptPlugins = useCallback(async (baseUrl: string) => {
    const capturedGen = syncGenerationRef.current;
    try {
      const res = await fetchWeaveDeptPlugins(baseUrl);
      if (
        !isAuthenticatedRef.current ||
        syncGenerationRef.current !== capturedGen
      ) {
        return;
      }
      if (Array.isArray(res.items)) {
        setDepartments(res.items);
      }
      setCanManageDepartments(Boolean(res.canManage));
    } catch {
      // Keep current list on transient error
    }
  }, []);

  const persistSnapshot = useCallback(
    (baseUrl: string, userId: string, snap: WorkspaceCacheSnapshot) => {
      cacheSnapshotRef.current = snap;
      syncCursorRef.current = snap.cursor;
      setTasks(snap.tasks);
      setApprovals(snap.approvals);
      setLastSyncedAt(snap.lastSyncedAt);
      setSelectedTaskId((prev) =>
        prev && snap.tasks.some((t) => t.id === prev)
          ? prev
          : snap.tasks[0]?.id ?? "",
      );
      void saveWorkspaceCache(baseUrl, userId, snap);
    },
    [],
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  const resetSessionState = useCallback(() => {
    syncGenerationRef.current += 1;
    syncPendingRef.current = null;
    isAuthenticatedRef.current = false;
    authTokenRef.current = null;
    clearToken();
    setIsAuthenticated(false);
    setAuthEmail(null);
    setAuthToken(null);
    setCanManageDepartments(false);
    setDepartments(DEFAULT_DEPARTMENTS.map((d) => ({ ...d })));
    setMembers([]);
    setCurrentUserId("");
    currentUserIdRef.current = "";
    setTasks([]);
    setApprovals([]);
    setMessagesByTask({});
    latestMsgReqByTaskRef.current.clear();
    nonSilentMsgLoadingCountRef.current = 0;
    setIsLoadingMessages(false);
    setLastSyncedAt(null);
    syncCursorRef.current = null;
    cacheSnapshotRef.current = null;
    setSelectedTaskId("");
    setSelectedPhaseIndex(0);
    setRejectingApprovalId(null);
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
    if (settings.theme !== "system") return;
    return subscribeSystemTheme(() => applyTheme("system"));
  }, [settings.theme]);

  // Auto-start embedded weave-kernel with the Tauri desktop app
  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      try {
        const info = await ensureKernelStarted(initialWorkspaceRootRef.current);
        if (cancelled) return;
        setKernelConn(info);
        kernelConnRef.current = info;
        if (!info.running || !info.url) {
          setKernelError(info.error);
          setKernelStatus(null);
          return;
        }
        setKernelError(null);
      } catch (err) {
        if (!cancelled) {
          setKernelError(
            err instanceof Error
              ? err.message
              : languageRef.current === "en-US"
                ? "Failed to start local kernel"
                : "启动本地内核失败",
          );
        }
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll live status whenever kernelConn is running (survives initial boot retry / restartKernel)
  useEffect(() => {
    if (!kernelConn?.running || !kernelConn.url) return;
    let cancelled = false;
    let bootFailures = 0;

    const poll = async () => {
      const active = kernelConnRef.current;
      if (!active?.running || !active.url || cancelled) return;
      try {
        const st = await fetchKernelStatus(active);
        if (cancelled) return;
        bootFailures = 0;
        setKernelStatus(st);
        setKernelError(st.lastError);
        setOpenhandsOnline(resolveOpenhandsOnline(st));
      } catch (err) {
        if (cancelled) return;
        bootFailures += 1;
        if (bootFailures > 4) {
          setKernelError(
            err instanceof Error
              ? err.message
              : languageRef.current === "en-US"
                ? "Kernel connection lost"
                : "内核连接中断",
          );
          setKernelStatus(null);
        }
      }
    };

    void poll();
    const pollTimer = window.setInterval(() => {
      void poll();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [kernelConn?.running, kernelConn?.url]);

  // Push live auth tokens + LLM config to embedded weave-kernel whenever they change
  useEffect(() => {
    if (!kernelConn?.running || !kernelConn.url) return;
    let cancelled = false;
    const trimmedApiKey = settings.llmApiKey.trim();
    const llmKeyPatch = buildLlmKeyConfigurePatch(
      prevLlmApiKeyRef.current,
      trimmedApiKey,
    );
    const payload = {
      weaveApiBase: settings.wanhuanApiBaseUrl,
      llmModel: settings.llmModel,
      llmBaseUrl: settings.llmBaseUrl,
      ...llmKeyPatch,
      sdkPath: settings.openhandsLocalSdkPath,
      workspaceRoot: settings.workspaceRoot,
      repoConcurrencyLock: settings.repoConcurrencyLock,
      ...(isAuthenticated && authToken
        ? {
            accessToken: authToken,
            refreshToken: getSavedRefreshToken(),
          }
        : { clearAuth: true }),
    };

    const pushWithRetry = async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        if (cancelled) return;
        try {
          const st = await configureKernel(kernelConn, payload);
          if (!cancelled) {
            prevLlmApiKeyRef.current = trimmedApiKey;
            setKernelStatus(st);
            setKernelError(st.lastError);
          }
          return;
        } catch {
          await new Promise((r) => window.setTimeout(r, 400));
        }
      }
    };

    void pushWithRetry();
    return () => {
      cancelled = true;
    };
  }, [
    authToken,
    isAuthenticated,
    kernelConn,
    settings.llmApiKey,
    settings.llmBaseUrl,
    settings.llmModel,
    settings.openhandsLocalSdkPath,
    settings.repoConcurrencyLock,
    settings.wanhuanApiBaseUrl,
    settings.workspaceRoot,
  ]);

  // Real local OpenHands connectivity probe (fallback when outside Tauri or kernel offline)
  useEffect(() => {
    if (kernelStatus?.kernelOnline) {
      setOpenhandsOnline(kernelStatus.engineRunning);
      return;
    }
    let cancelled = false;
    const runProbe = async () => {
      const ok = await probeOpenHands(settings.openhandsBaseUrl);
      if (!cancelled) setOpenhandsOnline(ok);
    };
    runProbe();
    const timer = window.setInterval(runProbe, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [kernelStatus?.engineRunning, kernelStatus?.kernelOnline, settings.openhandsBaseUrl]);

  const runSingleSync = useCallback(
    async (
      baseUrl: string,
      options: { silent?: boolean; forceFull?: boolean; userId?: string } = {},
    ) => {
      const { silent = false, forceFull = false } = options;
      const uid = options.userId || currentUserIdRef.current;
      if (!uid) return;
      const capturedGen = syncGenerationRef.current;

      if (!silent) setIsSyncingData(true);
      try {
        // Hydrate from local IndexedDB cache immediately on initial load (cache-first SWR)
        let baseSnap = forceFull ? null : cacheSnapshotRef.current;
        if (!forceFull && !baseSnap) {
          const loaded = await loadWorkspaceCache(baseUrl, uid);
          if (
            syncGenerationRef.current !== capturedGen ||
            !isAuthenticatedRef.current ||
            currentUserIdRef.current !== uid
          ) {
            return;
          }
          baseSnap = loaded;
          if (baseSnap) {
            cacheSnapshotRef.current = baseSnap;
            syncCursorRef.current = baseSnap.cursor;
            setTasks(baseSnap.tasks);
            setApprovals(baseSnap.approvals);
            setLastSyncedAt(baseSnap.lastSyncedAt);
            setSelectedTaskId((prev) =>
              prev && baseSnap!.tasks.some((t) => t.id === prev)
                ? prev
                : baseSnap!.tasks[0]?.id ?? "",
            );
          }
        }

        const cursor = forceFull ? null : baseSnap?.cursor ?? syncCursorRef.current;
        const delta = await syncWeaveDelta(baseUrl, cursor);
        if (
          syncGenerationRef.current !== capturedGen ||
          !isAuthenticatedRef.current ||
          currentUserIdRef.current !== uid
        ) {
          return;
        }
        const merged = mergeSyncDelta(baseSnap, delta);
        persistSnapshot(baseUrl, uid, merged);
      } catch (err) {
        if (
          syncGenerationRef.current !== capturedGen ||
          !isAuthenticatedRef.current ||
          currentUserIdRef.current !== uid
        ) {
          return;
        }
        if (
          err instanceof ApiAuthError &&
          (err.status === 401 || err.status === 403 || err.status === 422)
        ) {
          resetSessionState();
          showToast(
            languageRef.current === "en-US"
              ? "Session expired, please sign in again"
              : "登录状态已过期，请重新登录",
          );
        } else if (!silent) {
          showToast(
            err instanceof Error
              ? err.message
              : languageRef.current === "en-US"
                ? "Failed to sync workspace data"
                : "同步任务与审批失败",
          );
        }
      } finally {
        if (!silent) setIsSyncingData(false);
      }
    },
    [persistSnapshot, resetSessionState, showToast],
  );

  const syncWorkspaceData = useCallback(
    async (
      baseUrl: string,
      options: { silent?: boolean; forceFull?: boolean; userId?: string } = {},
    ) => {
      const uid = options.userId || currentUserIdRef.current;
      if (!uid) return;

      if (syncInFlightRef.current) {
        const prev = syncPendingRef.current;
        syncPendingRef.current = {
          baseUrl,
          silent: prev
            ? prev.silent && (options.silent ?? false)
            : (options.silent ?? false),
          forceFull: (prev?.forceFull ?? false) || (options.forceFull ?? false),
          userId: options.userId ?? prev?.userId,
        };
        await syncInFlightRef.current;
        return;
      }

      const loopPromise = (async () => {
        let nextReq: {
          baseUrl: string;
          silent: boolean;
          forceFull: boolean;
          userId?: string;
        } | null = {
          baseUrl,
          silent: options.silent ?? false,
          forceFull: options.forceFull ?? false,
          userId: options.userId,
        };
        while (nextReq) {
          const req = nextReq;
          syncPendingRef.current = null;
          await runSingleSync(req.baseUrl, {
            silent: req.silent,
            forceFull: req.forceFull,
            userId: req.userId,
          });
          nextReq = syncPendingRef.current;
        }
      })().finally(() => {
        if (syncInFlightRef.current === loopPromise) {
          syncInFlightRef.current = null;
        }
      });

      syncInFlightRef.current = loopPromise;
      await loopPromise;
    },
    [runSingleSync],
  );

  const clearCacheAndFullSync = useCallback(async () => {
    const uid = currentUserIdRef.current;
    if (!uid) {
      showToast(
        settings.language === "en-US"
          ? "Please sign in first"
          : "请先登录账号后再同步",
      );
      return;
    }
    syncGenerationRef.current += 1;
    syncPendingRef.current = null;
    if (syncInFlightRef.current) {
      await syncInFlightRef.current.catch(() => {});
    }
    syncPendingRef.current = null;
    cacheSnapshotRef.current = null;
    syncCursorRef.current = null;
    await clearWorkspaceCache(settings.wanhuanApiBaseUrl, uid);
    if (syncInFlightRef.current) {
      await syncInFlightRef.current.catch(() => {});
    }
    syncPendingRef.current = null;
    cacheSnapshotRef.current = null;
    syncCursorRef.current = null;
    await syncWorkspaceData(settings.wanhuanApiBaseUrl, {
      silent: false,
      forceFull: true,
      userId: uid,
    });
    showToast(
      settings.language === "en-US"
        ? "Cache cleared and full sync completed"
        : "已清空本地缓存并完成全量同步",
    );
  }, [settings.language, settings.wanhuanApiBaseUrl, showToast, syncWorkspaceData]);

  const setAutostart = useCallback(
    async (enabled: boolean) => {
      try {
        const applied = await setAutostartEnabled(enabled);
        setAutostartState(applied);
        setSettings((prev) => {
          const next = { ...prev, autoStart: applied };
          persistSettings(next);
          return next;
        });
        showToast(
          applied
            ? settings.language === "en-US"
              ? "Launch at startup enabled"
              : "已开启开机自启动"
            : settings.language === "en-US"
              ? "Launch at startup disabled"
              : "已关闭开机自启动",
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to update startup setting"
              : "修改开机自启动失败",
        );
      }
    },
    [settings.language, showToast],
  );

  // Restore saved session on mount with automatic 30-day rolling refresh
  useEffect(() => {
    const saved = getSavedToken();
    const savedRefresh = getSavedRefreshToken();
    if (!saved && !savedRefresh) {
      setIsAuthChecking(false);
      return;
    }
    let cancelled = false;
    const baseUrl = initialBaseUrlRef.current;

    (async () => {
      try {
        let activeToken = saved;
        let me: WanhuanMemberDto | null = null;

        if (activeToken) {
          try {
            me = await fetchWanhuanMe(baseUrl, activeToken);
          } catch (err) {
            if (
              !(
                err instanceof ApiAuthError &&
                (err.status === 401 || err.status === 422)
              )
            ) {
              return;
            }
            activeToken = null;
          }
        }

        if (!me && savedRefresh) {
          try {
            const renewed = await refreshWanhuanSession(baseUrl, savedRefresh);
            activeToken = renewed.token;
            me = renewed.me;
          } catch (err) {
            if (
              err instanceof ApiAuthError &&
              (err.status === 401 || err.status === 403 || err.status === 422)
            ) {
              if (!cancelled) clearToken();
            }
            return;
          }
        }

        if (!me || !activeToken || cancelled) {
          if (!cancelled && !savedRefresh) clearToken();
          return;
        }

        let list: WanhuanMemberDto[] = [me];
        try {
          list = await fetchWanhuanMembers(baseUrl, activeToken);
        } catch {
          // Keep current user if members list fails
        }
        if (cancelled) return;
        const mapped = buildMappedMembers(me, list);
        setMembers(mapped);
        setCurrentUserId(me.id);
        currentUserIdRef.current = me.id;
        isAuthenticatedRef.current = true;
        authTokenRef.current = activeToken;
        setIsAuthenticated(true);
        setAuthEmail(me.email ?? null);
        setAuthToken(activeToken);
        await Promise.all([
          syncWorkspaceData(baseUrl, { silent: true, userId: me.id }),
          refreshDeptPlugins(baseUrl),
        ]);
      } finally {
        if (!cancelled) setIsAuthChecking(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshDeptPlugins, syncWorkspaceData]);

  // Fetch conversation messages when switching to a task thread
  useEffect(() => {
    if (!isAuthenticated || !selectedTaskId || activeView !== "task_detail") return;
    const hasCached = Object.prototype.hasOwnProperty.call(messagesByTask, selectedTaskId);
    void refreshTaskMessages(settings.wanhuanApiBaseUrl, selectedTaskId, {
      silent: hasCached,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, isAuthenticated, selectedTaskId, settings.wanhuanApiBaseUrl, refreshTaskMessages]);

  // Real-time SSE push signal consumer (replaces periodic 20s sync polling)
  useEffect(() => {
    if (!isAuthenticated) return;
    const baseUrl = settings.wanhuanApiBaseUrl;
    let disposed = false;

    const stream = startWeaveSseStream({
      baseUrl,
      getToken: () => authTokenRef.current ?? getSavedToken(),
      onEvent: (evt) => {
        if (disposed || !isAuthenticatedRef.current) return;
        if (evt.type === "dept_plugin") {
          void refreshDeptPlugins(baseUrl);
        } else if (evt.type === "message") {
          const activeTid = selectedTaskIdRef.current;
          if (activeTid && evt.taskId === activeTid) {
            void refreshTaskMessages(baseUrl, activeTid, { silent: true });
          }
        } else if (
          evt.type === "task" ||
          evt.type === "approval" ||
          evt.type === "phase" ||
          evt.type === "feedback" ||
          evt.type === "deletion"
        ) {
          void syncWorkspaceData(baseUrl, { silent: true });
          const activeTid = selectedTaskIdRef.current;
          if (
            activeTid &&
            evt.type !== "deletion" &&
            (!evt.taskId || evt.taskId === activeTid)
          ) {
            void refreshTaskMessages(baseUrl, activeTid, { silent: true });
          }
        }
      },
      onReconnect: () => {
        if (disposed || !isAuthenticatedRef.current) return;
        void syncWorkspaceData(baseUrl, { silent: true });
        void refreshDeptPlugins(baseUrl);
        const activeTid = selectedTaskIdRef.current;
        if (activeTid) {
          void refreshTaskMessages(baseUrl, activeTid, { silent: true });
        }
      },
      onAuthExpired: () => {
        if (disposed || !isAuthenticatedRef.current) return;
        resetSessionState();
        showToast(
          languageRef.current === "en-US"
            ? "Session expired, please sign in again"
            : "登录状态已过期，请重新登录",
        );
      },
    });

    return () => {
      disposed = true;
      stream.stop();
    };
  }, [
    isAuthenticated,
    refreshDeptPlugins,
    refreshTaskMessages,
    resetSessionState,
    settings.wanhuanApiBaseUrl,
    showToast,
    syncWorkspaceData,
  ]);

  const setTheme = useCallback(
    (theme: ThemeMode) => {
      setSettings((prev) => {
        const next = { ...prev, theme };
        persistSettings(next);
        return next;
      });
      const isEn = settings.language === "en-US";
      const label =
        theme === "light"
          ? isEn
            ? "Light mode"
            : "浅色模式"
          : theme === "dark"
            ? isEn
              ? "Dark mode"
              : "深色模式"
            : isEn
              ? "System theme"
              : "跟随系统";
      showToast(isEn ? `Switched to ${label}` : `已切换为${label}`);
    },
    [settings.language, showToast],
  );

  const setLanguage = useCallback(
    (language: "zh-CN" | "en-US") => {
      setSettings((prev) => {
        const next = { ...prev, language };
        persistSettings(next);
        return next;
      });
      showToast(
        language === "en-US" ? "Switched to English" : "已切换为简体中文",
      );
    },
    [showToast],
  );

  const applyAuthenticatedSession = useCallback(
    async (token: string, me: WanhuanMemberDto, fallbackEmail?: string) => {
      let list: WanhuanMemberDto[] = [me];
      try {
        list = await fetchWanhuanMembers(settings.wanhuanApiBaseUrl, token);
      } catch {
        // Fallback to logged-in user only
      }
      const mapped = buildMappedMembers(me, list);
      setMembers(mapped);
      setCurrentUserId(me.id);
      currentUserIdRef.current = me.id;
      isAuthenticatedRef.current = true;
      authTokenRef.current = token;
      setIsAuthenticated(true);
      setAuthEmail(me.email ?? fallbackEmail ?? null);
      setAuthToken(token);
      await Promise.all([
        syncWorkspaceData(settings.wanhuanApiBaseUrl, {
          silent: false,
          userId: me.id,
        }),
        refreshDeptPlugins(settings.wanhuanApiBaseUrl),
      ]);
      showToast(
        settings.language === "en-US"
          ? `Signed in as ${me.name}`
          : `已登录万寰 / 星瀚账号：${me.name}`,
      );
    },
    [
      refreshDeptPlugins,
      settings.language,
      settings.wanhuanApiBaseUrl,
      showToast,
      syncWorkspaceData,
    ],
  );

  const loginWanhuan = useCallback(
    async (email: string, password: string) => {
      const { token, me } = await loginWithWanhuan(
        settings.wanhuanApiBaseUrl,
        email,
        password,
      );
      await applyAuthenticatedSession(token, me, email.trim());
    },
    [applyAuthenticatedSession, settings.wanhuanApiBaseUrl],
  );

  const loginWithBrowser = useCallback(async () => {
    const { token, me } = await startBrowserOAuthLogin(settings.wanhuanApiBaseUrl);
    await applyAuthenticatedSession(token, me);
  }, [applyAuthenticatedSession, settings.wanhuanApiBaseUrl]);

  const logoutWanhuan = useCallback(() => {
    resetSessionState();
    showToast(settings.language === "en-US" ? "Signed out" : "已退出登录");
  }, [resetSessionState, settings.language, showToast]);

  const refreshWanhuanMembers = useCallback(async () => {
    if (!isAuthenticated || !authToken) return;
    setIsRefreshingMembers(true);
    try {
      let activeToken = authToken;
      let me: WanhuanMemberDto;
      let list: WanhuanMemberDto[];
      try {
        [me, list] = await Promise.all([
          fetchWanhuanMe(settings.wanhuanApiBaseUrl, activeToken),
          fetchWanhuanMembers(settings.wanhuanApiBaseUrl, activeToken),
        ]);
      } catch (err) {
        const savedRefresh = getSavedRefreshToken();
        if (
          err instanceof ApiAuthError &&
          (err.status === 401 || err.status === 422) &&
          savedRefresh
        ) {
          const renewed = await refreshWanhuanSession(
            settings.wanhuanApiBaseUrl,
            savedRefresh,
          );
          activeToken = renewed.token;
          setAuthToken(activeToken);
          me = renewed.me;
          list = await fetchWanhuanMembers(settings.wanhuanApiBaseUrl, activeToken);
        } else {
          throw err;
        }
      }
      const mapped = buildMappedMembers(me, list);
      setMembers(mapped);
      setCurrentUserId(me.id);
      currentUserIdRef.current = me.id;
      setAuthEmail(me.email ?? authEmail);
      await Promise.all([
        syncWorkspaceData(settings.wanhuanApiBaseUrl, {
          silent: false,
          userId: me.id,
        }),
        refreshDeptPlugins(settings.wanhuanApiBaseUrl),
      ]);
      showToast(
        settings.language === "en-US"
          ? `Synced ${mapped.length} members & tasks`
          : `已同步 ${mapped.length} 位成员与最新任务`,
      );
    } catch (err) {
      if (
        err instanceof ApiAuthError &&
        (err.status === 401 || err.status === 403 || err.status === 422)
      ) {
        resetSessionState();
        showToast(
          settings.language === "en-US"
            ? "Session expired, please sign in again"
            : "登录状态已过期，请重新登录",
        );
      } else {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to refresh members"
              : "刷新成员列表失败",
        );
      }
    } finally {
      setIsRefreshingMembers(false);
    }
  }, [
    authEmail,
    authToken,
    isAuthenticated,
    refreshDeptPlugins,
    resetSessionState,
    settings.language,
    settings.wanhuanApiBaseUrl,
    showToast,
    syncWorkspaceData,
  ]);

  const guestUser = useMemo(
    () => buildGuestUser(settings.language),
    [settings.language],
  );

  const currentUser = useMemo(
    () =>
      isAuthenticated
        ? members.find((m) => m.id === currentUserId) ?? members[0] ?? guestUser
        : guestUser,
    [isAuthenticated, members, currentUserId, guestUser],
  );

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? tasks[0] ?? null,
    [tasks, selectedTaskId],
  );

  const pendingMyApprovalCount = useMemo(
    () =>
      isAuthenticated
        ? approvals.filter(
            (a) => a.status === "pending" && a.approverId === currentUserId,
          ).length
        : 0,
    [approvals, currentUserId, isAuthenticated],
  );

  const selectGlobalNav = useCallback((view: "inbox" | "all" | "settings") => {
    setActiveView(view);
    setSelectedDeptId(null);
  }, []);

  const saveSettings = useCallback(
    (next: WeaveSettings) => {
      setSettings(next);
      persistSettings(next);
      showToast(next.language === "en-US" ? "Settings saved" : "设置已保存");
    },
    [showToast],
  );

  const resetSettings = useCallback(() => {
    const isEn = settings.language === "en-US";
    const defaults = clearPersistedSettings();
    setSettings(defaults);
    showToast(isEn ? "Restored default settings" : "已恢复默认设置");
  }, [settings.language, showToast]);

  const selectDepartment = useCallback((deptId: string) => {
    setActiveView("dept");
    setSelectedDeptId(deptId);
  }, []);

  const openTask = useCallback(
    (taskId: string) => {
      const target = tasks.find((t) => t.id === taskId);
      setSelectedTaskId(taskId);
      setActiveView("task_detail");
      if (target && target.phases.length > 0) {
        const activeIdx = target.phases.findIndex((p) => p.status === "active");
        setSelectedPhaseIndex(activeIdx >= 0 ? activeIdx : target.phases.length - 1);
      } else {
        setSelectedPhaseIndex(0);
      }
    },
    [tasks],
  );

  const selectPhase = useCallback((idx: number) => {
    setSelectedPhaseIndex(idx);
  }, []);

  const toggleTrace = useCallback((traceKey: string) => {
    setExpandedTraces((prev) => ({ ...prev, [traceKey]: !prev[traceKey] }));
  }, []);

  const updateTaskVisibility = useCallback(
    async (taskId: string, visibility: TaskVisibility) => {
      try {
        const updated = await updateWeaveTask(settings.wanhuanApiBaseUrl, taskId, {
          visibility,
        });
        setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
        const label =
          visibility === "private"
            ? settings.language === "en-US"
              ? "Private"
              : "仅自己"
            : visibility === "dept"
              ? settings.language === "en-US"
                ? "Dept"
                : "部门共享"
              : settings.language === "en-US"
                ? "Cross-Dept"
                : "跨部门";
        showToast(
          settings.language === "en-US"
            ? `Visibility updated: ${label}`
            : `已将可见范围调整为：${label}`,
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to update visibility"
              : "修改可见范围失败",
        );
      }
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const removeTask = useCallback(
    async (taskId: string) => {
      try {
        await deleteWeaveTask(settings.wanhuanApiBaseUrl, taskId);
        setTasks((prev) => {
          const next = prev.filter((t) => t.id !== taskId);
          if (selectedTaskId === taskId) {
            setSelectedTaskId(next[0]?.id ?? "");
            setActiveView("all");
          }
          return next;
        });
        setApprovals((prev) => prev.filter((a) => a.taskId !== taskId));
        setMessagesByTask((prev) => {
          const next = { ...prev };
          delete next[taskId];
          return next;
        });
        showToast(settings.language === "en-US" ? "Task deleted" : "任务已删除");
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to delete task"
              : "删除任务失败",
        );
      }
    },
    [selectedTaskId, settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const approveItem = useCallback(
    async (approvalId: string) => {
      try {
        const res = await decideWeaveApproval(
          settings.wanhuanApiBaseUrl,
          approvalId,
          "approve",
        );
        setApprovals((prev) =>
          prev.map((a) => (a.id === approvalId ? res.approval : a)),
        );
        if (res.task) {
          setTasks((prev) =>
            prev.map((t) => (t.id === res.task!.id ? res.task! : t)),
          );
          void refreshTaskMessages(settings.wanhuanApiBaseUrl, res.task.id, {
            silent: true,
          });
        }
        const conn = kernelConnRef.current;
        if (conn?.running && conn.url) {
          void wakeKernel(conn).catch(() => {});
        }
        showToast(
          settings.language === "en-US"
            ? `Approved: ${res.approval.title}`
            : `已批准放行：${res.approval.title}`,
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Approval action failed"
              : "审批操作失败",
        );
      }
    },
    [refreshTaskMessages, settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const confirmRejectItem = useCallback(
    async (approvalId: string, note: string) => {
      try {
        const res = await decideWeaveApproval(
          settings.wanhuanApiBaseUrl,
          approvalId,
          "reject",
          note.trim(),
        );
        setApprovals((prev) =>
          prev.map((a) => (a.id === approvalId ? res.approval : a)),
        );
        if (res.task) {
          setTasks((prev) =>
            prev.map((t) => (t.id === res.task!.id ? res.task! : t)),
          );
          void refreshTaskMessages(settings.wanhuanApiBaseUrl, res.task.id, {
            silent: true,
          });
        }
        setRejectingApprovalId(null);
        const conn = kernelConnRef.current;
        if (conn?.running && conn.url) {
          void wakeKernel(conn).catch(() => {});
        }
        showToast(
          settings.language === "en-US"
            ? "Changes requested"
            : "已携带批注打回",
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Reject action failed"
              : "打回操作失败",
        );
      }
    },
    [refreshTaskMessages, settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const installPlugin = useCallback(
    async (input: DepartmentPluginInput) => {
      const created = await createWeaveDeptPlugin(
        settings.wanhuanApiBaseUrl,
        input,
      );
      setDepartments((prev) =>
        [...prev, created].sort(
          (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
        ),
      );
      showToast(
        settings.language === "en-US"
          ? `Added department: ${created.name}`
          : `已添加部门：${created.name}`,
      );
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const updateDepartment = useCallback(
    async (
      deptId: string,
      patch: Partial<Omit<DepartmentPluginInput, "id">>,
    ) => {
      const updated = await updateWeaveDeptPlugin(
        settings.wanhuanApiBaseUrl,
        deptId,
        patch,
      );
      setDepartments((prev) =>
        prev
          .map((d) => (d.id === deptId ? updated : d))
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      );
      showToast(
        settings.language === "en-US"
          ? `Updated department: ${updated.name}`
          : `已更新部门：${updated.name}`,
      );
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const deleteDepartment = useCallback(
    async (deptId: string) => {
      await deleteWeaveDeptPlugin(settings.wanhuanApiBaseUrl, deptId);
      setDepartments((prev) => prev.filter((d) => d.id !== deptId));
      setSelectedDeptId((prev) => {
        if (prev === deptId) {
          setActiveView("all");
          return null;
        }
        return prev;
      });
      showToast(
        settings.language === "en-US"
          ? "Department removed"
          : "已删除部门",
      );
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const createTask = useCallback(
    async (input: CreateTaskInput) => {
      const res = await createWeaveTask(settings.wanhuanApiBaseUrl, input);
      setTasks((prev) => [res.task, ...prev]);
      const createdApproval = res.approval;
      if (createdApproval) {
        setApprovals((prev) => [createdApproval, ...prev]);
      }
      setSelectedTaskId(res.task.id);
      setSelectedPhaseIndex(0);
      setActiveView("task_detail");
      const conn = kernelConnRef.current;
      if (conn?.running && conn.url) {
        void wakeKernel(conn).catch(() => {});
      }
      showToast(
        settings.language === "en-US"
          ? `Task created: ${res.task.title}`
          : `已创建任务：${res.task.title}`,
      );
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast],
  );

  const sendComposerFeedback = useCallback(
    async (text: string, model: string, meta?: AgentComposerMeta) => {
      if (!selectedTask) return;
      const rawAttachments = Array.isArray(meta?.attachments)
        ? meta.attachments
        : [];
      const textWithSnippets = buildFeedbackPromptWithAttachments(
        text,
        rawAttachments,
      );
      if (!textWithSnippets) return;

      const attachmentsMeta: AgentAttachmentInput[] = rawAttachments.map(
        (att) => ({
          name: att.name,
          type: att.type,
          size: att.size,
          isImage: Boolean(att.isImage),
          ...(att.uploadAsFile !== undefined
            ? { uploadAsFile: Boolean(att.uploadAsFile) }
            : {}),
          ...(att.dataUrl ? { dataUrl: att.dataUrl } : {}),
        }),
      );

      const imageUrls = attachmentsMeta
        .filter((a) => a.isImage && !a.uploadAsFile && Boolean(a.dataUrl))
        .map((a) => a.dataUrl!);

      try {
        const conn = kernelConnRef.current;
        const isKernelOnline = Boolean(
          conn?.running && conn.url && kernelStatus?.kernelOnline,
        );
        const plan = computeFeedbackDispatchPlan({
          agentType: selectedTask.agentType,
          repoPath: selectedTask.repoPath,
          executionState: selectedTask.executionState,
          ohConversationId: selectedTask.ohConversationId,
          isKernelOnline,
        });

        let updated = await sendWeaveTaskFeedback(
          settings.wanhuanApiBaseUrl,
          selectedTask.id,
          textWithSnippets,
          model,
          {
            requeue: plan.shouldRequeue,
            attachments: attachmentsMeta,
          },
        );
        setTasks((prev) =>
          prev.map((t) => (t.id === updated.id ? updated : t)),
        );
        setSelectedPhaseIndex(Math.max(0, updated.phases.length - 1));
        void refreshTaskMessages(settings.wanhuanApiBaseUrl, updated.id, {
          silent: true,
        });

        let forwarded = false;
        let fallbackRequeued = false;
        if (plan.isOpenHandsExec && selectedTask.executionState !== "awaiting_intake") {
          if (plan.canDirectFollowup && conn) {
            try {
              const st = await sendFollowup(
                conn,
                selectedTask.id,
                textWithSnippets,
                imageUrls,
              );
              setKernelStatus(st);
              forwarded = true;
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === updated.id
                    ? { ...t, status: "running", executionState: "running" }
                    : t,
                ),
              );
            } catch {
              // Direct follow-up failed (e.g. conversation expired on agent-server);
              // fallback-requeue the task so worker.dispatch_one can spin up a fresh run.
              try {
                updated = await updateWeaveTask(
                  settings.wanhuanApiBaseUrl,
                  updated.id,
                  { status: "running", executionState: "queued" },
                );
                setTasks((prev) =>
                  prev.map((t) => (t.id === updated.id ? updated : t)),
                );
                fallbackRequeued = true;
              } catch {
                // Keep saved feedback even if fallback PATCH fails
              }
            }
            if (!forwarded) {
              void wakeKernel(conn).catch(() => {});
            }
          } else if (conn?.running && conn.url) {
            void wakeKernel(conn).catch(() => {});
          }
        }

        showToast(
          forwarded
            ? settings.language === "en-US"
              ? "Feedback saved & sent to kernel"
              : "已保存并下发至编码内核"
            : plan.shouldRequeue || fallbackRequeued
              ? settings.language === "en-US"
                ? "Feedback saved & task requeued"
                : "已保存指令并重新加入编码队列"
              : settings.language === "en-US"
                ? "Feedback saved"
                : "已保存补充指令",
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to send instruction"
              : "发送指令失败",
        );
        throw err;
      }
    },
    [
      kernelStatus?.kernelOnline,
      refreshTaskMessages,
      selectedTask,
      settings.language,
      settings.wanhuanApiBaseUrl,
      showToast,
    ],
  );

  const startEngine = useCallback(async () => {
    let conn = kernelConnRef.current;
    if (!conn?.running || !conn.url) {
      conn = await ensureKernelStarted(settings.workspaceRoot);
      setKernelConn(conn);
      kernelConnRef.current = conn;
      if (!conn.running || !conn.url) {
        setKernelError(conn.error);
        showToast(
          conn.error ||
            (settings.language === "en-US"
              ? "Failed to start kernel"
              : "内核启动失败"),
        );
        return;
      }
      await new Promise((r) => window.setTimeout(r, 600));
    }
    try {
      const st = await startKernelEngine(conn);
      setKernelStatus(st);
      setKernelError(st.lastError);
      showToast(
        settings.language === "en-US"
          ? "OpenHands engine starting..."
          : "正在启动 OpenHands 编码引擎...",
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : settings.language === "en-US"
            ? "Failed to start engine"
            : "启动引擎失败";
      setKernelError(msg);
      showToast(msg);
    }
  }, [settings.language, settings.workspaceRoot, showToast]);

  const stopEngine = useCallback(async () => {
    const conn = kernelConnRef.current;
    if (!conn?.running || !conn.url) return;
    try {
      const st = await stopKernelEngine(conn);
      setKernelStatus(st);
      setOpenhandsOnline(false);
      showToast(
        settings.language === "en-US"
          ? "OpenHands engine stopped"
          : "已停止 OpenHands 编码引擎",
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : settings.language === "en-US"
            ? "Failed to stop engine"
            : "停止引擎失败",
      );
    }
  }, [settings.language, showToast]);

  const restartKernel = useCallback(async () => {
    try {
      const info = await restartKernelProcess(settings.workspaceRoot);
      setKernelConn(info);
      kernelConnRef.current = info;
      setKernelStatus(null);
      setKernelError(info.error);
      if (info.running && info.url) {
        showToast(
          settings.language === "en-US"
            ? "Embedded kernel restarted"
            : "已重启内置 weave-kernel",
        );
      } else {
        showToast(
          info.error ||
            (settings.language === "en-US"
              ? "Failed to restart kernel"
              : "重启内核失败"),
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : settings.language === "en-US"
            ? "Failed to restart kernel"
            : "重启内核失败";
      setKernelError(msg);
      showToast(msg);
    }
  }, [settings.language, settings.workspaceRoot, showToast]);

  const handleKernelTaskAction = useCallback(
    async (action: "pause" | "resume" | "interrupt", taskId: string) => {
      const conn = kernelConnRef.current;
      if (!conn?.running || !conn.url) {
        showToast(
          settings.language === "en-US"
            ? "Kernel is not running"
            : "内置内核未运行",
        );
        return;
      }
      try {
        const st = await kernelTaskAction(conn, action, taskId);
        setKernelStatus(st);
        const msg =
          action === "pause"
            ? settings.language === "en-US"
              ? "Task paused"
              : "已暂停编码任务"
            : action === "resume"
              ? settings.language === "en-US"
                ? "Task resumed"
                : "已继续编码任务"
              : settings.language === "en-US"
                ? "Task interrupted"
                : "已终止编码任务";
        showToast(msg);
        void syncWorkspaceData(settings.wanhuanApiBaseUrl, { silent: true });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : settings.language === "en-US"
              ? "Failed to operate coding task"
              : "操作编码任务失败",
        );
      }
    },
    [settings.language, settings.wanhuanApiBaseUrl, showToast, syncWorkspaceData],
  );

  const selectedTaskMessages = useMemo(
    () => (selectedTask ? messagesByTask[selectedTask.id] ?? [] : []),
    [messagesByTask, selectedTask],
  );

  return {
    members,
    currentUserId,
    currentUser,
    isAuthenticated,
    isAuthChecking,
    authEmail,
    isRefreshingMembers,
    isSyncingData,
    lastSyncedAt,
    autostartEnabled,
    openhandsOnline,
    kernelConnUrl: kernelConn?.url ?? null,
    kernelLogPath: kernelConn?.log_path ?? null,
    kernelStatus,
    kernelError,
    startEngine,
    stopEngine,
    restartKernel,
    pauseKernelTask: (taskId: string) => handleKernelTaskAction("pause", taskId),
    resumeKernelTask: (taskId: string) => handleKernelTaskAction("resume", taskId),
    interruptKernelTask: (taskId: string) => handleKernelTaskAction("interrupt", taskId),
    activeView,
    selectedDeptId,
    selectedTaskId,
    selectedTask,
    selectedPhaseIndex,
    expandedTraces,
    rejectingApprovalId,
    departments,
    canManageDepartments,
    tasks,
    approvals,
    messagesByTask,
    selectedTaskMessages,
    isLoadingMessages,
    settings,
    pendingMyApprovalCount,
    toastMsg,
    showToast,
    loginWanhuan,
    loginWithBrowser,
    logoutWanhuan,
    refreshWanhuanMembers,
    refreshTaskMessages,
    syncWorkspaceData,
    selectGlobalNav,
    saveSettings,
    resetSettings,
    setTheme,
    setLanguage,
    setAutostart,
    clearCacheAndFullSync,
    selectDepartment,
    openTask,
    selectPhase,
    toggleTrace,
    updateTaskVisibility,
    removeTask,
    approveItem,
    setRejectingApprovalId,
    confirmRejectItem,
    installPlugin,
    updateDepartment,
    deleteDepartment,
    createTask,
    sendComposerFeedback,
  };
}
