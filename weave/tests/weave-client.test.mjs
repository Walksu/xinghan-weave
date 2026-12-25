import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function loadTsModule(relPath) {
  const result = await build({
    entryPoints: [path.join(rootDir, relPath)],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(dataUrl);
}

async function loadCombinedTsModules(relPaths) {
  const contents = relPaths.map((p) => `export * from "./${p.replace(/\\/g, "/")}";`).join("\n");
  const result = await build({
    stdin: { contents, resolveDir: rootDir, loader: "ts" },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(dataUrl);
}

// Lightweight localStorage mock for Node environment
function installWindowMock() {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
    crypto: {
      getRandomValues: (arr) => {
        for (let i = 0; i < arr.length; i++) arr[i] = i + 1;
        return arr;
      },
    },
  };
  return store;
}

let storage;
beforeEach(() => {
  storage = installWindowMock();
});

test("settingsStorage migrates legacy HTTP backend URL to HTTPS", async () => {
  const { loadSettings, DEFAULT_SETTINGS } = await loadTsModule(
    "src/services/settingsStorage.ts",
  );
  storage.set(
    "xinghan_weave_settings_v1",
    JSON.stringify({ wanhuanApiBaseUrl: "http://122.51.249.16/" }),
  );
  const loaded = loadSettings();
  assert.equal(loaded.wanhuanApiBaseUrl, "https://122.51.249.16");
  assert.equal(loaded.theme, DEFAULT_SETTINGS.theme);

  // Custom URL must remain untouched
  storage.set(
    "xinghan_weave_settings_v1",
    JSON.stringify({ wanhuanApiBaseUrl: "http://192.168.1.10:5000" }),
  );
  assert.equal(loadSettings().wanhuanApiBaseUrl, "http://192.168.1.10:5000");
});

test("i18n helper localizes department names and tags cleanly", async () => {
  const { localizeDeptName, localizeDeptTag } = await loadTsModule(
    "src/services/i18n.ts",
  );
  assert.equal(localizeDeptName("code_general", "研发编码", false), "研发编码");
  assert.equal(localizeDeptName("code_general", "研发编码", true), "Engineering");
  assert.equal(localizeDeptTag("流水线", true), "Flow");
  assert.equal(localizeDeptTag("OH", true), "OH");
});

test("authorizedJsonFetch performs single-flight refresh on concurrent 401s", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  auth.saveTokens("expired_access", "valid_refresh");

  let refreshCalls = 0;
  const authHeadersSeen = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const headers = new Headers(init.headers);
    const bearer = headers.get("Authorization");

    if (u.endsWith("/api/weave/oauth/refresh")) {
      refreshCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(bearer, "Bearer valid_refresh");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            access_token: "fresh_access",
            refresh_token: "fresh_refresh",
            user: {
              id: "U1",
              user_pk: 1,
              email: "a@test.com",
              name: "Alice",
              short_name: "A",
              employee_no: null,
              department: "集团总部",
              position_title: "内部成员",
              avatar_url: null,
              is_verified: true,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    authHeadersSeen.push(bearer);
    if (bearer === "Bearer expired_access") {
      return new Response(JSON.stringify({ message: "expired" }), { status: 401 });
    }
    return new Response(JSON.stringify({ success: true, data: [{ id: "wt_1" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const [a, b] = await Promise.all([
    auth.authorizedJsonFetch("https://122.51.249.16", "/api/weave/tasks"),
    auth.authorizedJsonFetch("https://122.51.249.16", "/api/weave/approvals"),
  ]);

  assert.equal(refreshCalls, 1, "concurrent 401s must share one refresh request");
  assert.deepEqual(a, [{ id: "wt_1" }]);
  assert.deepEqual(b, [{ id: "wt_1" }]);
  assert.equal(auth.getSavedToken(), "fresh_access");
  assert.equal(auth.getSavedRefreshToken(), "fresh_refresh");
  assert.ok(authHeadersSeen.includes("Bearer fresh_access"));
});

test("authorizedJsonFetch preserves tokens on temporary network outage", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  auth.saveTokens("keep_me", "keep_refresh");
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };

  await assert.rejects(() =>
    auth.authorizedJsonFetch("https://122.51.249.16", "/api/weave/tasks"),
  );
  assert.equal(auth.getSavedToken(), "keep_me");
  assert.equal(auth.getSavedRefreshToken(), "keep_refresh");
});

test("weaveApi sends expected routes, methods, and payloads", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  const api = await loadTsModule("src/services/weaveApi.ts");
  auth.saveTokens("tok_ok", "ref_ok");

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return new Response(
      JSON.stringify({ success: true, data: { ok: true } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  await api.createWeaveTask("https://122.51.249.16/", {
    title: "T1",
    deptId: "code_general",
    gatePolicy: "strict",
    visibility: "dept",
    assigneeId: "U1",
    approverId: "U2",
    description: "Desc",
  });
  await api.updateWeaveTask("https://122.51.249.16", "wt_1", { visibility: "private" });
  await api.sendWeaveTaskFeedback("https://122.51.249.16", "wt_1", "Note", "auto");
  await api.decideWeaveApproval("https://122.51.249.16", "wa_1", "reject", "Fix it");
  await api.deleteWeaveTask("https://122.51.249.16", "wt_1");

  assert.equal(calls[0].url, "https://122.51.249.16/api/weave/tasks");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body.approverId, "U2");

  assert.equal(calls[1].url, "https://122.51.249.16/api/weave/tasks/wt_1");
  assert.equal(calls[1].method, "PATCH");

  assert.equal(calls[2].url, "https://122.51.249.16/api/weave/tasks/wt_1/feedback");
  assert.equal(calls[2].method, "POST");

  assert.equal(calls[3].url, "https://122.51.249.16/api/weave/approvals/wa_1/decision");
  assert.equal(calls[3].body.decision, "reject");
  assert.equal(calls[3].body.note, "Fix it");

  assert.equal(calls[4].url, "https://122.51.249.16/api/weave/tasks/wt_1");
  assert.equal(calls[4].method, "DELETE");
});

test("mergeSyncDelta upserts changes and purges tombstoned IDs", async () => {
  const { mergeSyncDelta } = await loadTsModule("src/services/weaveCache.ts");

  const initial = mergeSyncDelta(null, {
    fullSync: true,
    serverCursor: "2026-12-22T03:00:00+00:00",
    tasks: [
      { id: "wt_1", title: "Old", updatedAtIso: "2026-12-22T02:00:00+00:00" },
      { id: "wt_2", title: "Keep", updatedAtIso: "2026-12-22T02:30:00+00:00" },
    ],
    approvals: [
      { id: "wa_1", title: "A1", createdAtIso: "2026-12-22T02:00:00+00:00" },
    ],
    deletedTaskIds: [],
    deletedApprovalIds: [],
  });
  assert.equal(initial.tasks.length, 2);
  assert.equal(initial.tasks[0].id, "wt_2");

  const next = mergeSyncDelta(initial, {
    fullSync: false,
    serverCursor: "2026-12-22T03:05:00+00:00",
    tasks: [
      { id: "wt_1", title: "Updated", updatedAtIso: "2026-12-22T03:04:00+00:00" },
      { id: "wt_3", title: "New", updatedAtIso: "2026-12-22T03:05:00+00:00" },
    ],
    approvals: [],
    deletedTaskIds: ["wt_2"],
    deletedApprovalIds: ["wa_1"],
  });

  assert.equal(next.cursor, "2026-12-22T03:05:00+00:00");
  assert.deepEqual(
    next.tasks.map((t) => t.id),
    ["wt_3", "wt_1"],
  );
  assert.equal(next.tasks[1].title, "Updated");
  assert.equal(next.approvals.length, 0);
});

test("saveToken clears stale refresh token and subscribeAuthTokens notifies on updates", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  const events = [];
  const unsub = auth.subscribeAuthTokens((snap) => {
    events.push(snap);
  });

  auth.saveTokens("oauth_access", "oauth_refresh");
  assert.equal(auth.getSavedToken(), "oauth_access");
  assert.equal(auth.getSavedRefreshToken(), "oauth_refresh");

  // Password login calls saveToken() and must clear stale OAuth refresh token
  auth.saveToken("pw_access");
  assert.equal(auth.getSavedToken(), "pw_access");
  assert.equal(auth.getSavedRefreshToken(), null);

  auth.clearToken();
  assert.equal(auth.getSavedToken(), null);
  assert.equal(auth.getSavedRefreshToken(), null);

  unsub();
  auth.saveToken("after_unsub");

  assert.deepEqual(events, [
    { token: "oauth_access", refreshToken: "oauth_refresh" },
    { token: "pw_access", refreshToken: null },
    { token: null, refreshToken: null },
  ]);
});

test("authorizedJsonFetch notifies subscribeAuthTokens on silent background refresh", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  auth.saveTokens("expired_tok", "ref_tok_1");

  const notifications = [];
  const unsub = auth.subscribeAuthTokens((snap) => notifications.push(snap));

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const bearer = new Headers(init.headers).get("Authorization");
    if (u.endsWith("/api/weave/oauth/refresh")) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            access_token: "bg_fresh_access",
            refresh_token: "bg_fresh_refresh",
            user: {
              id: "U1",
              user_pk: 1,
              email: "a@test.com",
              name: "Alice",
              short_name: "A",
              employee_no: null,
              department: "集团总部",
              position_title: "内部成员",
              avatar_url: null,
              is_verified: true,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (bearer === "Bearer expired_tok") {
      return new Response(JSON.stringify({ message: "expired" }), { status: 401 });
    }
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  await auth.authorizedJsonFetch("https://122.51.249.16", "/api/weave/tasks");
  unsub();

  assert.deepEqual(notifications, [
    { token: "bg_fresh_access", refreshToken: "bg_fresh_refresh" },
  ]);
});

test("kernelClient.sendFollowup and configureKernel send expected headers and payloads", async () => {
  const { kernelClient, configureKernel } = await loadTsModule(
    "src/services/kernelClient.ts",
  );
  const conn = {
    running: true,
    url: "http://127.0.0.1:18790",
    token: "wk_secret_tok",
    error: null,
  };

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method,
      tokenHeader: new Headers(init.headers).get("X-Weave-Kernel-Token"),
      body: init.body ? JSON.parse(init.body) : null,
    });
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          kernelOnline: true,
          engineRunning: false,
          engineStarting: false,
          agentServerUrl: null,
          sdkVersion: null,
          hasAuthToken: true,
          hasLlmKey: false,
          llmModel: "openai/deepseek-chat",
          activeTaskIds: ["wt_9"],
          lastError: null,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  await configureKernel(conn, {
    clearLlmApiKey: true,
    repoConcurrencyLock: false,
    sdkPath: "D:\\sdk",
  });
  await kernelClient.sendFollowup(conn, "wt_9", "Add unit tests for parser");

  assert.equal(calls[0].url, "http://127.0.0.1:18790/configure");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].tokenHeader, "wk_secret_tok");
  assert.equal(calls[0].body.clearLlmApiKey, true);
  assert.equal(calls[0].body.repoConcurrencyLock, false);

  assert.equal(calls[1].url, "http://127.0.0.1:18790/tasks/followup/wt_9");
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].tokenHeader, "wk_secret_tok");
  assert.deepEqual(calls[1].body, { message: "Add unit tests for parser" });
});

test("resolveOpenhandsOnline reflects engineRunning rather than kernelOnline", async () => {
  const { resolveOpenhandsOnline, buildLlmKeyConfigurePatch } = await loadTsModule(
    "src/hooks/useWeaveStore.ts",
  );
  assert.equal(
    resolveOpenhandsOnline({ kernelOnline: true, engineRunning: false }),
    false,
  );
  assert.equal(
    resolveOpenhandsOnline({ kernelOnline: true, engineRunning: true }),
    true,
  );
  assert.equal(
    resolveOpenhandsOnline({ kernelOnline: false, engineRunning: false }),
    false,
  );

  assert.deepEqual(buildLlmKeyConfigurePatch("", ""), {});
  assert.deepEqual(buildLlmKeyConfigurePatch("", " sk-test "), {
    llmApiKey: "sk-test",
  });
  assert.deepEqual(buildLlmKeyConfigurePatch("sk-test", ""), {
    clearLlmApiKey: true,
  });
});

test("OpenHandsModal aligns with R4 headless integration without :3000 web UI links", () => {
  const modalPath = path.join(
    rootDir,
    "src/components/modals/OpenHandsModal.tsx",
  );
  const src = fs.readFileSync(modalPath, "utf8");
  assert.equal(src.includes("localhost:3000"), false);
  assert.equal(src.includes("conversations/new"), false);
  assert.equal(src.includes("openExternalUrl"), false);
  assert.ok(src.includes("weave-kernel.log"));
  assert.ok(src.includes("activeTaskIds"));
  assert.ok(src.includes("ohConversationId"));
});

test("probeLocalEndpoint validates URLs and probes reachability truthfully", async () => {
  const { probeLocalEndpoint } = await loadTsModule("src/services/openhandsProbe.ts");
  assert.equal((await probeLocalEndpoint("")).ok, false);
  assert.equal((await probeLocalEndpoint("not-a-url")).ok, false);
  assert.equal((await probeLocalEndpoint("ftp://127.0.0.1:8090")).ok, false);

  globalThis.fetch = async () => new Response("", { status: 200 });
  assert.deepEqual(await probeLocalEndpoint("http://127.0.0.1:8090"), { ok: true });

  globalThis.fetch = async () => {
    throw new TypeError("ECONNREFUSED");
  };
  const down = await probeLocalEndpoint("http://127.0.0.1:8090");
  assert.equal(down.ok, false);
  assert.ok(down.error);
});

test("weaveApi department plugin CRUD sends expected routes and methods", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  const api = await loadTsModule("src/services/weaveApi.ts");
  auth.saveTokens("tok_admin", "ref_admin");

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return new Response(
      JSON.stringify({ success: true, data: { ok: true } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  await api.fetchWeaveDeptPlugins("https://122.51.249.16");
  await api.createWeaveDeptPlugin("https://122.51.249.16", {
    id: "content_ops",
    name: "自媒体与内容",
    icon: "pen-tool",
    engine: "Native SDK",
    tag: "轻量",
    isCoding: false,
    sortOrder: 60,
  });
  await api.updateWeaveDeptPlugin("https://122.51.249.16", "content_ops", {
    name: "内容增长部",
    tag: "混合",
  });
  await api.deleteWeaveDeptPlugin("https://122.51.249.16", "content_ops");

  assert.equal(calls[0].url, "https://122.51.249.16/api/weave/dept-plugins");
  assert.equal(calls[0].method, "GET");

  assert.equal(calls[1].url, "https://122.51.249.16/api/weave/dept-plugins");
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].body.id, "content_ops");

  assert.equal(calls[2].url, "https://122.51.249.16/api/weave/dept-plugins/content_ops");
  assert.equal(calls[2].method, "PATCH");
  assert.equal(calls[2].body.name, "内容增长部");

  assert.equal(calls[3].url, "https://122.51.249.16/api/weave/dept-plugins/content_ops");
  assert.equal(calls[3].method, "DELETE");
});

test("weaveApi.createWeaveTask sends agentType and createWeaveDeptPlugin supports pure organizational fields", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  const api = await loadTsModule("src/services/weaveApi.ts");
  auth.saveTokens("tok_ok", "ref_ok");

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return new Response(
      JSON.stringify({ success: true, data: { ok: true } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  await api.createWeaveTask("https://122.51.249.16", {
    title: "Automated Task",
    deptId: "product_writing",
    agentType: "openhands_coder",
    gatePolicy: "final_only",
    visibility: "dept",
    assigneeId: "U1",
    approverId: "U2",
    repoPath: "D:\\repos\\docs-gen",
    description: "Run coder agent",
  });
  await api.createWeaveTask("https://122.51.249.16", {
    title: "Manual Task",
    deptId: "code_general",
    agentType: "manual",
    gatePolicy: "strict",
    visibility: "dept",
    assigneeId: "U1",
    approverId: "U2",
    description: "Human review only",
  });
  await api.createWeaveDeptPlugin("https://122.51.249.16", {
    id: "growth_team",
    name: "增长团队",
    label: "增长组",
    icon: "globe",
    sortOrder: 70,
    description: "市场与增长协同",
  });

  assert.equal(calls[0].url, "https://122.51.249.16/api/weave/tasks");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body.agentType, "openhands_coder");
  assert.equal(calls[0].body.deptId, "product_writing");

  assert.equal(calls[1].url, "https://122.51.249.16/api/weave/tasks");
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].body.agentType, "manual");
  assert.equal(calls[1].body.deptId, "code_general");

  assert.equal(calls[2].url, "https://122.51.249.16/api/weave/dept-plugins");
  assert.equal(calls[2].method, "POST");
  assert.equal(calls[2].body.id, "growth_team");
  assert.equal(calls[2].body.name, "增长团队");
  assert.equal("engine" in calls[2].body, false);
  assert.equal("tag" in calls[2].body, false);
  assert.equal("isCoding" in calls[2].body, false);
});

test("Sidebar, PluginModal, and NewTaskModal enforce department vs agent decoupling", () => {
  const sidebarSrc = fs.readFileSync(
    path.join(rootDir, "src/components/layout/Sidebar.tsx"),
    "utf8",
  );
  assert.ok(sidebarSrc.includes("部门与团队"));
  assert.equal(sidebarSrc.includes("插件化"), false);
  assert.equal(sidebarSrc.includes("d.tag"), false);

  const pluginModalSrc = fs.readFileSync(
    path.join(rootDir, "src/components/modals/PluginModal.tsx"),
    "utf8",
  );
  assert.ok(pluginModalSrc.includes("管理部门与团队"));
  assert.equal(/setEngine|setTag|setIsCoding/.test(pluginModalSrc), false);
  assert.equal(/\b(engine|tag|isCoding)\s*:/.test(pluginModalSrc), false);
  assert.equal(/\bd\.(engine|tag|isCoding)\b/.test(pluginModalSrc), false);

  const newTaskModalSrc = fs.readFileSync(
    path.join(rootDir, "src/components/modals/NewTaskModal.tsx"),
    "utf8",
  );
  assert.ok(newTaskModalSrc.includes("openhands_coder"));
  assert.ok(newTaskModalSrc.includes("manual"));
  assert.equal(newTaskModalSrc.includes("isCoding"), false);
  assert.equal(/native_sdk|hybrid_runner|custom_agent/.test(newTaskModalSrc), false);
});

function makeSseResponse(chunks, status = 200) {
  const encoder = new TextEncoder();
  let idx = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (idx < chunks.length) {
        const chunk = chunks[idx++];
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
}

test("startWeaveSseStream parses multi-line data, cross-chunk CRLF, ignores comments, reconnects with Last-Event-ID, and stops cleanly", async () => {
  const { saveTokens, getSavedToken, startWeaveSseStream } = await loadCombinedTsModules([
    "src/services/wanhuanAuth.ts",
    "src/services/weaveSse.ts",
  ]);
  saveTokens("tok_sse_1", "ref_sse_1");

  const events = [];
  let reconnectCalls = 0;
  let authExpiredCalls = 0;
  const seenRequests = [];
  let attempt = 0;

  let handle = null;
  globalThis.fetch = async (url, init = {}) => {
    attempt += 1;
    const headers = new Headers(init.headers);
    seenRequests.push({
      url: String(url),
      auth: headers.get("Authorization"),
      lastEventId: headers.get("Last-Event-ID"),
    });

    if (attempt === 1) {
      // Split \r\n across chunk boundary and include multi-line data:, comments, and malformed JSON
      return makeSseResponse([
        "retry: 3000\r\n\r\n: connected\r\n\r\n: ping\r",
        '\nid: 100-1\r\nevent: task\r\ndata: {"type":"task","action":"created",\r\ndata: "entityId":"wt_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:00:00Z"}\r\n\r\n',
        "event: task\ndata: {not-valid-json\n\n",
      ]);
    }

    // Attempt 2: deliver dept_plugin event and keep stream open until aborted
    const encoder = new TextEncoder();
    const openStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'id: 100-2\nevent: dept_plugin\ndata: {"type":"dept_plugin","action":"updated","entityId":"code_general","taskId":null,"deptId":"code_general","ts":"2026-12-23T05:00:01Z"}\n\n',
          ),
        );
        init.signal?.addEventListener(
          "abort",
          () => {
            try {
              controller.close();
            } catch {
              // ignore already closed
            }
          },
          { once: true },
        );
      },
    });
    return new Response(openStream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  const abortCtrl = new AbortController();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for SSE events")), 2000);
    handle = startWeaveSseStream({
      baseUrl: "https://122.51.249.16/",
      getToken: () => getSavedToken(),
      backoffMs: [10, 20],
      signal: abortCtrl.signal,
      onReconnect: () => {
        reconnectCalls += 1;
      },
      onAuthExpired: () => {
        authExpiredCalls += 1;
      },
      onEvent: (evt) => {
        events.push(evt);
        if (events.length === 2) {
          clearTimeout(timeout);
          resolve();
        }
      },
    });
  });

  abortCtrl.abort();
  handle.stop();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(authExpiredCalls, 0);
  assert.equal(reconnectCalls, 2);
  assert.equal(seenRequests[0].url, "https://122.51.249.16/api/weave/events/stream");
  assert.equal(seenRequests[0].auth, "Bearer tok_sse_1");
  assert.equal(seenRequests[0].lastEventId, null);
  assert.equal(seenRequests[1].lastEventId, "100-1");
  assert.equal(events[0].type, "task");
  assert.equal(events[0].entityId, "wt_1");
  assert.equal(events[0].id, "100-1");
  assert.equal(events[1].type, "dept_plugin");
  assert.equal(events[1].taskId, null);
});

test("startWeaveSseStream shares single-flight refresh on 401, treats transient refresh null as backoff, and stops on 403", async () => {
  const auth = await loadCombinedTsModules([
    "src/services/wanhuanAuth.ts",
    "src/services/weaveSse.ts",
  ]);
  const { startWeaveSseStream } = auth;

  // 1. Concurrent SSE 401 + authorizedJsonFetch 401 share 1 refresh request
  auth.saveTokens("expired_sse", "valid_ref");
  let refreshCount = 0;
  const sseTokensSeen = [];
  let handle = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const bearer = new Headers(init.headers).get("Authorization");
    if (u.endsWith("/api/weave/oauth/refresh")) {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            access_token: "fresh_sse_tok",
            refresh_token: "fresh_sse_ref",
            user: {
              id: "U1",
              user_pk: 1,
              email: "a@test.com",
              name: "Alice",
              short_name: "A",
              employee_no: null,
              department: "集团总部",
              position_title: "内部成员",
              avatar_url: null,
              is_verified: true,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (u.endsWith("/api/weave/events/stream")) {
      sseTokensSeen.push(bearer);
      if (bearer === "Bearer expired_sse") {
        return new Response("", { status: 401 });
      }
      return makeSseResponse([
        'event: approval\ndata: {"type":"approval","action":"decided","entityId":"wa_1","taskId":"wt_1","deptId":"code_general","ts":"2026-12-23T05:01:00Z"}\n\n',
      ]);
    }
    if (bearer === "Bearer expired_sse") {
      return new Response("", { status: 401 });
    }
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const sseGotEvent = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for post-refresh SSE event")), 2000);
    handle = startWeaveSseStream({
      baseUrl: "https://122.51.249.16",
      getToken: () => auth.getSavedToken(),
      backoffMs: [10, 20],
      onEvent: (evt) => {
        clearTimeout(timeout);
        handle.stop();
        resolve(evt);
      },
    });
  });

  const [httpRes, sseEvt] = await Promise.all([
    auth.authorizedJsonFetch("https://122.51.249.16", "/api/weave/tasks"),
    sseGotEvent,
  ]);
  assert.equal(refreshCount, 1, "SSE and HTTP 401s must share a single refresh");
  assert.deepEqual(httpRes, { ok: true });
  assert.equal(sseEvt.type, "approval");
  assert.deepEqual(sseTokensSeen, ["Bearer expired_sse", "Bearer fresh_sse_tok"]);

  // 2. Transient refresh failure (500) while refresh token still exists -> backs off, does NOT expire session
  auth.saveTokens("expired_transient", "keep_ref_token");
  let transientAttempts = 0;
  let transientExpired = 0;
  let transientRecovered = false;
  let handle2 = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const bearer = new Headers(init.headers).get("Authorization");
    if (u.endsWith("/api/weave/oauth/refresh")) {
      transientAttempts += 1;
      if (transientAttempts === 1) {
        return new Response("upstream 502", { status: 502 });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            access_token: "recovered_tok",
            refresh_token: "recovered_ref",
            user: {
              id: "U1",
              user_pk: 1,
              email: "a@test.com",
              name: "Alice",
              short_name: "A",
              employee_no: null,
              department: "集团总部",
              position_title: "内部成员",
              avatar_url: null,
              is_verified: true,
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (bearer === "Bearer recovered_tok") {
      transientRecovered = true;
      return makeSseResponse([
        'event: feedback\ndata: {"type":"feedback","action":"added","entityId":"wt_2","taskId":"wt_2","deptId":"code_general","ts":"2026-12-23T05:02:00Z"}\n\n',
      ]);
    }
    return new Response("", { status: 401 });
  };

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for transient backoff recovery")), 2000);
    handle2 = startWeaveSseStream({
      baseUrl: "https://122.51.249.16",
      getToken: () => auth.getSavedToken(),
      backoffMs: [15, 25],
      onAuthExpired: () => {
        transientExpired += 1;
      },
      onEvent: () => {
        clearTimeout(timeout);
        handle2.stop();
        resolve();
      },
    });
  });

  assert.equal(transientExpired, 0);
  assert.equal(transientRecovered, true);
  assert.equal(transientAttempts, 2);

  // 3. HTTP 403 -> fatal onAuthExpired() and clears tokens
  auth.saveTokens("inactive_tok", "inactive_ref");
  let expiredOn403 = 0;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "USER_INACTIVE" }), { status: 403 });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for 403 onAuthExpired")), 2000);
    startWeaveSseStream({
      baseUrl: "https://122.51.249.16",
      getToken: () => auth.getSavedToken(),
      backoffMs: [10],
      onAuthExpired: () => {
        expiredOn403 += 1;
        clearTimeout(timeout);
        resolve();
      },
      onEvent: () => {},
    });
  });

  assert.equal(expiredOn403, 1);
  assert.equal(auth.getSavedToken(), null);
  assert.equal(auth.getSavedRefreshToken(), null);
});

test("wakeKernel sends POST /wake with X-Weave-Kernel-Token and useWeaveStore replaces 20s polling with SSE + coalesced sync", async () => {
  const { wakeKernel } = await loadTsModule("src/services/kernelClient.ts");
  const wakeCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    wakeCalls.push({
      url: String(url),
      method: init.method,
      token: new Headers(init.headers).get("X-Weave-Kernel-Token"),
    });
    return new Response(
      JSON.stringify({ success: true, data: { kernelOnline: true, activeTaskIds: [] } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const skipped = await wakeKernel({ running: false, url: null, token: "wk", error: null });
  assert.equal(skipped, null);
  assert.equal(wakeCalls.length, 0);

  const st = await wakeKernel({
    running: true,
    url: "http://127.0.0.1:18790",
    token: "wk_wake_tok",
    error: null,
  });
  assert.equal(st.kernelOnline, true);
  assert.equal(wakeCalls.length, 1);
  assert.equal(wakeCalls[0].url, "http://127.0.0.1:18790/wake");
  assert.equal(wakeCalls[0].method, "POST");
  assert.equal(wakeCalls[0].token, "wk_wake_tok");

  // Verify useWeaveStore.ts has no 20s setInterval polling, routes SSE events, coalesces syncs, and guards stale writes
  const storeSrc = fs.readFileSync(
    path.join(rootDir, "src/hooks/useWeaveStore.ts"),
    "utf8",
  );
  assert.equal(/setInterval\([^;]*20[_,]?000/.test(storeSrc), false);
  assert.ok(storeSrc.includes("startWeaveSseStream"));
  assert.ok(storeSrc.includes('evt.type === "dept_plugin"'));
  assert.ok(storeSrc.includes("refreshDeptPlugins(baseUrl)"));
  for (const t of ["task", "approval", "phase", "feedback", "deletion"]) {
    assert.ok(storeSrc.includes(`evt.type === "${t}"`));
  }
  assert.ok(storeSrc.includes("syncWorkspaceData(baseUrl, { silent: true })"));
  assert.ok(storeSrc.includes("syncInFlightRef"));
  assert.ok(storeSrc.includes("syncPendingRef"));
  assert.ok(storeSrc.includes("syncGenerationRef"));
  assert.ok(storeSrc.includes("wakeKernel(conn)"));
  assert.ok(storeSrc.includes('evt.type === "message"'));
  assert.ok(storeSrc.includes("refreshTaskMessages"));
});

test("fetchWeaveTaskMessages and postWeaveTaskMessage send expected routes and params", async () => {
  const auth = await loadTsModule("src/services/wanhuanAuth.ts");
  const api = await loadTsModule("src/services/weaveApi.ts");
  auth.saveTokens("tok_msg", "ref_msg");

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return new Response(
      JSON.stringify({ success: true, data: { items: [], lastId: null, hasMore: false } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  await api.fetchWeaveTaskMessages("https://122.51.249.16", "wt_msg_1", {
    afterId: 12,
    limit: 100,
  });
  await api.postWeaveTaskMessage("https://122.51.249.16", "wt_msg_1", {
    role: "user",
    content: "Hello thread",
    sourceEventId: "ui:msg:1",
  });

  assert.equal(
    calls[0].url,
    "https://122.51.249.16/api/weave/tasks/wt_msg_1/messages?after_id=12&limit=100",
  );
  assert.equal(calls[0].method, "GET");
  assert.equal(
    calls[1].url,
    "https://122.51.249.16/api/weave/tasks/wt_msg_1/messages",
  );
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].body.sourceEventId, "ui:msg:1");
  assert.equal(calls[1].body.content, "Hello thread");
});

test("groupTasksByRecency groups tasks into today/yesterday/earlier accurately", async () => {
  const { groupTasksByRecency } = await loadTsModule("src/utils/taskGrouping.ts");
  const now = new Date(2026, 11, 25, 15, 0, 0).getTime(); // 2026-12-25 15:00 local
  const tasks = [
    { id: "t_old", updatedAtIso: new Date(2026, 11, 20, 10, 0, 0).toISOString() },
    { id: "t_yest", updatedAtIso: new Date(2026, 11, 24, 22, 0, 0).toISOString() },
    { id: "t_today_1", updatedAtIso: new Date(2026, 11, 25, 9, 0, 0).toISOString() },
    { id: "t_today_2", updatedAtIso: new Date(2026, 11, 25, 14, 30, 0).toISOString() },
  ];

  const groups = groupTasksByRecency(tasks, now);
  assert.deepEqual(
    groups.map((g) => g.key),
    ["today", "yesterday", "earlier"],
  );
  assert.deepEqual(
    groups[0].tasks.map((t) => t.id),
    ["t_today_2", "t_today_1"],
  );
  assert.deepEqual(groups[1].tasks.map((t) => t.id), ["t_yest"]);
  assert.deepEqual(groups[2].tasks.map((t) => t.id), ["t_old"]);
});

test("Sidebar defaults recentScope to mine and TaskDetailView renders only weave_messages", () => {
  const sidebarSrc = fs.readFileSync(
    path.join(rootDir, "src/components/layout/Sidebar.tsx"),
    "utf8",
  );
  assert.ok(sidebarSrc.includes('useState<"mine" | "shared">("mine")'));
  assert.ok(sidebarSrc.includes("groupTasksByRecency"));

  const detailSrc = fs.readFileSync(
    path.join(rootDir, "src/components/views/TaskDetailView.tsx"),
    "utf8",
  );
  assert.ok(detailSrc.includes("ChatMessage"));
  assert.ok(detailSrc.includes("ToolEventRow"));
  assert.ok(detailSrc.includes("InlineDiffCard"));
  assert.ok(detailSrc.includes("InlineApprovalCard"));
  assert.ok(detailSrc.includes("empty-thread-state"));
  // Strictly enforce A2: never synthesize fallback thread rows from task.phases
  assert.equal(detailSrc.includes("task.phases"), false);
  assert.equal(detailSrc.includes("localhost:3000"), false);

  const mdSrc = fs.readFileSync(
    path.join(rootDir, "src/components/chat/MarkdownRenderer.tsx"),
    "utf8",
  );
  assert.ok(mdSrc.includes("rehypeSanitize"));
  assert.ok(mdSrc.includes("MARKDOWN_SANITIZE_SCHEMA"));
  assert.equal(mdSrc.includes('"style"'), false);
  assert.equal(mdSrc.includes('"data:"'), false);
});

test("computeFeedbackDispatchPlan avoids duplicate requeue + sendFollowup race and handles attachments cleanly", async () => {
  const {
    computeFeedbackDispatchPlan,
    buildFeedbackPromptWithAttachments,
  } = await loadTsModule("src/hooks/useWeaveStore.ts");

  // 1. Kernel online + existing ohConversationId + idle/awaiting_review -> direct follow-up ONLY (no requeue race)
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "openhands_coder",
      repoPath: "D:\\repo",
      executionState: "awaiting_review",
      ohConversationId: "conv-123",
      isKernelOnline: true,
    }),
    { isOpenHandsExec: true, canDirectFollowup: true, shouldRequeue: false },
  );

  // 2. Kernel online + already queued -> do not double-send via sendFollowup
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "openhands_coder",
      repoPath: "D:\\repo",
      executionState: "queued",
      ohConversationId: "conv-123",
      isKernelOnline: true,
    }),
    { isOpenHandsExec: true, canDirectFollowup: false, shouldRequeue: false },
  );

  // 3. Kernel offline + existing ohConversationId -> requeue for later pickup
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "openhands_coder",
      repoPath: "D:\\repo",
      executionState: "awaiting_review",
      ohConversationId: "conv-123",
      isKernelOnline: false,
    }),
    { isOpenHandsExec: true, canDirectFollowup: false, shouldRequeue: true },
  );

  // 4. Kernel online + no ohConversationId yet + completed -> requeue
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "openhands_coder",
      repoPath: "D:\\repo",
      executionState: "completed",
      ohConversationId: null,
      isKernelOnline: true,
    }),
    { isOpenHandsExec: true, canDirectFollowup: false, shouldRequeue: true },
  );

  // 5. awaiting_intake -> never direct follow-up or requeue
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "openhands_coder",
      repoPath: "D:\\repo",
      executionState: "awaiting_intake",
      ohConversationId: "conv-123",
      isKernelOnline: true,
    }),
    { isOpenHandsExec: true, canDirectFollowup: false, shouldRequeue: false },
  );

  // 6. Manual mode -> neither
  assert.deepEqual(
    computeFeedbackDispatchPlan({
      agentType: "manual",
      repoPath: "D:\\repo",
      executionState: "idle",
      ohConversationId: "conv-123",
      isKernelOnline: true,
    }),
    { isOpenHandsExec: false, canDirectFollowup: false, shouldRequeue: false },
  );

  // 7. buildFeedbackPromptWithAttachments preserves textSnippet, binary files, and uploadAsFile images
  const prompt = buildFeedbackPromptWithAttachments("Check these", [
    { name: "app.ts", type: "text/typescript", size: 42, isImage: false, textSnippet: "const x = 1;" },
    { name: "dump.bin", type: "application/octet-stream", size: 512, isImage: false },
    { name: "raw.png", type: "image/png", size: 1024, isImage: true, uploadAsFile: true },
    { name: "vis.png", type: "image/png", size: 2048, isImage: true, uploadAsFile: false, dataUrl: "data:image/png;base64,AAA=" },
  ]);
  assert.ok(prompt.includes("Check these"));
  assert.ok(prompt.includes("[Attached file: app.ts]"));
  assert.ok(prompt.includes("const x = 1;"));
  assert.ok(prompt.includes("[Attached binary file: dump.bin (512 bytes)]"));
  assert.ok(prompt.includes("[Attached file: raw.png (1024 bytes)]"));
});

test("useWeaveStore localizes resetSettings and fallback errors, paginates messages, and separates kernel poll effect", () => {
  const storeSrc = fs.readFileSync(
    path.join(rootDir, "src/hooks/useWeaveStore.ts"),
    "utf8",
  );
  assert.ok(storeSrc.includes("Restored default settings"));
  assert.ok(storeSrc.includes("latestMsgReqByTaskRef"));
  assert.ok(storeSrc.includes("nonSilentMsgLoadingCountRef"));
  assert.ok(storeSrc.includes("seenCursors"));
  assert.ok(storeSrc.includes("res.hasMore"));
  assert.ok(storeSrc.includes("kernelLogPath"));
  assert.ok(storeSrc.includes("}, [kernelConn?.running, kernelConn?.url]);"));
});

test("services localize error messages based on active language setting", async () => {
  const { probeLocalEndpoint } = await loadTsModule("src/services/openhandsProbe.ts");
  const { kernelClient } = await loadTsModule("src/services/kernelClient.ts");
  const { authorizedJsonFetch } = await loadTsModule("src/services/wanhuanAuth.ts");
  const { setAutostartEnabled } = await loadTsModule("src/services/autostart.ts");

  storage.set("xinghan_weave_settings_v1", JSON.stringify({ language: "en-US" }));

  const emptyProbe = await probeLocalEndpoint("");
  assert.equal(emptyProbe.ok, false);
  assert.equal(emptyProbe.error, "URL is empty");

  const badProbe = await probeLocalEndpoint("not-a-url");
  assert.equal(badProbe.ok, false);
  assert.equal(badProbe.error, "Invalid URL format");

  await assert.rejects(
    () =>
      kernelClient.fetchKernelStatus({
        running: false,
        url: null,
        token: "",
        error: null,
      }),
    /Local weave-kernel is not started/,
  );

  await assert.rejects(
    () => authorizedJsonFetch("https://122.51.249.16", "/api/weave/tasks"),
    /Not signed in or session expired/,
  );

  await assert.rejects(
    () => setAutostartEnabled(true),
    /Launch at startup is only supported in the desktop app/,
  );

  storage.set("xinghan_weave_settings_v1", JSON.stringify({ language: "zh-CN" }));
  const badProbeZh = await probeLocalEndpoint("not-a-url");
  assert.equal(badProbeZh.error, "URL 格式无效");
});

async function loadHookStoreBundle() {
  const pkgPath = JSON.stringify(path.join(rootDir, "package.json"));
  const result = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { useWeaveStore } from "./src/hooks/useWeaveStore.ts";
      `,
      resolveDir: rootDir,
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    banner: {
      js: `import { createRequire as __weaveCreateRequire } from "node:module"; const require = __weaveCreateRequire(${pkgPath});`,
    },
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(dataUrl);
}

function createHookRunner(React, fn) {
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const hooks = [];
  let index = 0;

  const depsChanged = (prev, next) =>
    !prev ||
    !next ||
    prev.length !== next.length ||
    next.some((d, i) => !Object.is(d, prev[i]));

  const dispatcher = {
    useState(initial) {
      const i = index++;
      if (!(i in hooks)) {
        hooks[i] = typeof initial === "function" ? initial() : initial;
      }
      const setState = (action) => {
        hooks[i] = typeof action === "function" ? action(hooks[i]) : action;
      };
      return [hooks[i], setState];
    },
    useRef(initial) {
      const i = index++;
      if (!(i in hooks)) {
        hooks[i] = { current: initial };
      }
      return hooks[i];
    },
    useMemo(factory, deps) {
      const i = index++;
      if (!(i in hooks) || depsChanged(hooks[i].deps, deps)) {
        hooks[i] = { value: factory(), deps };
      }
      return hooks[i].value;
    },
    useCallback(cb, deps) {
      const i = index++;
      if (!(i in hooks) || depsChanged(hooks[i].deps, deps)) {
        hooks[i] = { value: cb, deps };
      }
      return hooks[i].value;
    },
    useEffect() {},
    useLayoutEffect() {},
    useContext(ctx) {
      return ctx._currentValue;
    },
    useId() {
      const i = index++;
      if (!(i in hooks)) hooks[i] = `:r${i}:`;
      return hooks[i];
    },
  };

  return {
    render(...args) {
      const prevH = internals.H;
      internals.H = dispatcher;
      index = 0;
      try {
        return fn(...args);
      } finally {
        internals.H = prevH;
      }
    },
  };
}

test("useWeaveStore.refreshTaskMessages paginates >500 messages via after_id and isolates isLoadingMessages across session resets", async () => {
  const { React, useWeaveStore } = await loadHookStoreBundle();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  const storageMap = new Map();

  globalThis.window = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    crypto: {
      getRandomValues: (arr) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = i + 1;
        return arr;
      },
    },
  };

  try {
    const makeMsgs = (startSeq, count, taskId) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `wm_${startSeq + idx}`,
        seqId: startSeq + idx,
        taskId,
        role: "tool",
        senderId: null,
        senderName: "Tool",
        content: `Msg ${startSeq + idx}`,
        metadata: {},
        time: "12:00",
      }));

    let resolveSlowSession1;
    let resolveSlowSession2;
    const msgQueries = [];

    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/api/auth/login")) {
        return new Response(
          JSON.stringify({ success: true, data: { access_token: "tok_sess" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.endsWith("/api/weave/me")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "U1",
              user_pk: 1,
              email: "u1@test.com",
              name: "Alice",
              short_name: "A",
              employee_no: null,
              department: "集团总部",
              position_title: "内部成员",
              avatar_url: null,
              is_verified: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.endsWith("/api/weave/members")) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/api/weave/sync")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              fullSync: true,
              serverCursor: "c1",
              tasks: [],
              approvals: [],
              deletedTaskIds: [],
              deletedApprovalIds: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.endsWith("/api/weave/dept-plugins")) {
        return new Response(
          JSON.stringify({ success: true, data: { items: [], canManage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/api/weave/tasks/wt_page/messages")) {
        msgQueries.push(u);
        const parsed = new URL(u);
        const afterId = parsed.searchParams.get("after_id");
        if (!afterId) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { items: makeMsgs(1, 500, "wt_page"), lastId: 500, hasMore: true },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: { items: makeMsgs(501, 2, "wt_page"), lastId: 502, hasMore: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/api/weave/tasks/wt_s1/messages")) {
        return await new Promise((resolve) => {
          resolveSlowSession1 = () =>
            resolve(
              new Response(
                JSON.stringify({
                  success: true,
                  data: { items: makeMsgs(1, 1, "wt_s1"), lastId: 1, hasMore: false },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
              ),
            );
        });
      }
      if (u.includes("/api/weave/tasks/wt_s2/messages")) {
        return await new Promise((resolve) => {
          resolveSlowSession2 = () =>
            resolve(
              new Response(
                JSON.stringify({
                  success: true,
                  data: { items: makeMsgs(1, 1, "wt_s2"), lastId: 1, hasMore: false },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
              ),
            );
        });
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    };

    const runner = createHookRunner(React, () => useWeaveStore());
    let store = runner.render();
    await store.loginWanhuan("u1@test.com", "pass");
    store = runner.render();

    // (a) Multi-page cursor pagination collects all 502 messages
    await store.refreshTaskMessages("https://122.51.249.16", "wt_page");
    store = runner.render();
    assert.equal(store.messagesByTask.wt_page?.length, 502);
    assert.equal(store.messagesByTask.wt_page?.[501]?.id, "wm_502");
    assert.equal(msgQueries.length, 2);
    assert.ok(msgQueries[1].includes("after_id=500"));
    assert.equal(store.isLoadingMessages, false);

    // (b) Cross-session resetSessionState + re-login isLoadingMessages isolation
    const p1 = store.refreshTaskMessages("https://122.51.249.16", "wt_s1");
    store = runner.render();
    assert.equal(store.isLoadingMessages, true);

    store.logoutWanhuan();
    store = runner.render();
    assert.equal(store.isLoadingMessages, false);

    await store.loginWanhuan("u1@test.com", "pass");
    store = runner.render();

    const p2 = store.refreshTaskMessages("https://122.51.249.16", "wt_s2");
    store = runner.render();
    assert.equal(store.isLoadingMessages, true);

    // Stale Session 1 request finishes while Session 2's request is still in-flight
    resolveSlowSession1();
    await p1;
    store = runner.render();
    assert.equal(
      store.isLoadingMessages,
      true,
      "Stale pre-logout request must not clear Session 2 isLoadingMessages",
    );
    assert.equal(store.messagesByTask.wt_s1, undefined);

    // Session 2 request finishes -> clears isLoadingMessages and writes wt_s2
    resolveSlowSession2();
    await p2;
    store = runner.render();
    assert.equal(store.isLoadingMessages, false);
    assert.equal(store.messagesByTask.wt_s2?.length, 1);
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});
