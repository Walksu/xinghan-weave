import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function loadRegistryAndManualBundle() {
  const pkgPath = JSON.stringify(path.join(rootDir, "package.json"));
  const result = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { renderToStaticMarkup } from "react-dom/server";
        export { I18nProvider } from "./src/services/i18n.ts";
        export {
          AGENT_PLUGINS,
          RESERVED_AGENT_EXTENSION_IDS,
          registerAgentPlugin,
          getRegisteredAgentPlugins,
          resolveAgentPlugin,
        } from "./src/agents/registry.ts";
        export { ManualWorkspace } from "./src/agents/manual/ManualWorkspace.tsx";
        export { InlineApprovalCard } from "./src/components/chat/InlineApprovalCard.tsx";
        export { InlineDiffCard } from "./src/components/chat/InlineDiffCard.tsx";
        export { ChatMessage } from "./src/components/chat/ChatMessage.tsx";
        export { ToolEventRow } from "./src/components/chat/ToolEventRow.tsx";
        export { EmptyThreadState } from "./src/agents/shared/EmptyThreadState.tsx";
      `,
      resolveDir: rootDir,
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    write: false,
    banner: {
      js: `import { createRequire as __weaveCreateRequire } from "node:module"; const require = __weaveCreateRequire(${pkgPath});`,
    },
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(dataUrl);
}

test("resolveAgentPlugin resolves openhands_coder, manual, and falls back to manual for unknown/null", async () => {
  const { resolveAgentPlugin } = await loadRegistryAndManualBundle();

  const coder = resolveAgentPlugin("openhands_coder");
  assert.equal(coder.id, "openhands_coder");
  assert.equal(coder.supportsCodingControls, true);
  assert.equal(coder.supportsAttachments, true);
  assert.equal(typeof coder.Workspace, "function");

  const manual = resolveAgentPlugin("manual");
  assert.equal(manual.id, "manual");
  assert.equal(manual.supportsCodingControls, false);
  assert.equal(manual.supportsAttachments, false);
  assert.equal(typeof manual.Workspace, "function");

  assert.equal(resolveAgentPlugin(null).id, "manual");
  assert.equal(resolveAgentPlugin(undefined).id, "manual");
  assert.equal(resolveAgentPlugin("").id, "manual");
  assert.equal(resolveAgentPlugin("nonexistent_agent_id").id, "manual");
  assert.equal(resolveAgentPlugin("toString").id, "manual");
});

test("RESERVED_AGENT_EXTENSION_IDS, registerAgentPlugin, and getRegisteredAgentPlugins work as expected", async () => {
  const {
    AGENT_PLUGINS,
    RESERVED_AGENT_EXTENSION_IDS,
    registerAgentPlugin,
    getRegisteredAgentPlugins,
    resolveAgentPlugin,
  } = await loadRegistryAndManualBundle();

  assert.ok(RESERVED_AGENT_EXTENSION_IDS.includes("product_writing"));
  assert.ok(RESERVED_AGENT_EXTENSION_IDS.includes("content_ops"));

  const initialIds = getRegisteredAgentPlugins().map((p) => p.id);
  assert.ok(initialIds.includes("openhands_coder"));
  assert.ok(initialIds.includes("manual"));

  const DummyWorkspace = () => null;
  registerAgentPlugin({
    id: "product_writing",
    labelZh: "产品文档 Agent",
    labelEn: "Product Writing",
    descriptionZh: "PRD 生成",
    descriptionEn: "PRD generation",
    supportsCodingControls: false,
    supportsAttachments: true,
    Workspace: DummyWorkspace,
  });

  try {
    const resolved = resolveAgentPlugin("product_writing");
    assert.equal(resolved.id, "product_writing");
    assert.equal(resolved.Workspace, DummyWorkspace);
    assert.ok(
      getRegisteredAgentPlugins().some((p) => p.id === "product_writing"),
    );
  } finally {
    delete AGENT_PLUGINS.product_writing;
  }
});

test("ManualWorkspace renders manual-workspace, InlineApprovalCard, MemberAvatar, and ZERO coding controls", async () => {
  const {
    React,
    renderToStaticMarkup,
    I18nProvider,
    ManualWorkspace,
    InlineApprovalCard,
    InlineDiffCard,
    ChatMessage,
    ToolEventRow,
    EmptyThreadState,
  } = await loadRegistryAndManualBundle();

  const members = [
    {
      id: "U1",
      name: "Alice Chen",
      shortName: "AC",
      role: "PM",
      deptId: "product_writing",
      avatarBg: "#E0E7FF",
      avatarText: "#3730A3",
    },
    {
      id: "U2",
      name: "Bob Li",
      shortName: "BL",
      role: "Tech Lead",
      deptId: "code_general",
      avatarBg: "#DCFCE7",
      avatarText: "#166534",
    },
  ];

  // Include repoPath / ohConversationId / running kernelStatus on task to prove
  // ManualWorkspace never leaks coding controls even when those fields are present.
  const task = {
    id: "wt_manual_1",
    title: "Manual Spec Sign-Off",
    deptId: "product_writing",
    deptLabel: "Product & Specs",
    agentType: "manual",
    engineLabel: "Manual",
    status: "needs_approval",
    visibility: "dept",
    creatorId: "U1",
    assigneeId: "U1",
    collaboratorIds: ["U1", "U2"],
    updatedAt: "10:30",
    diffStats: "",
    repoPath: "D:\\repos\\secret-should-not-render",
    ohConversationId: "oh_conv_should_not_render",
    executionState: "running",
    branch: null,
    ohSessionUrl: null,
    phases: [],
    codeArtifact: null,
    prdArtifact: null,
  };

  const approvals = [
    {
      id: "wa_1",
      taskId: "wt_manual_1",
      title: "Intake Approval Gate",
      deptLabel: "Product & Specs",
      requester: "Alice Chen",
      approverId: "U2",
      time: "10:25",
      summary: "Please review Q4 PRD scope.",
      evidence: ["prd-v1.md"],
      status: "pending",
      gateType: "intake",
    },
  ];

  const messages = [
    {
      id: "wm_1",
      seqId: 1,
      taskId: "wt_manual_1",
      role: "user",
      senderId: "U1",
      senderName: "Alice Chen",
      content: "Uploaded the initial spec for team review.",
      metadata: {},
      time: "10:20",
    },
    {
      id: "wm_2",
      seqId: 2,
      taskId: "wt_manual_1",
      role: "approval",
      senderId: null,
      senderName: "WEAVE Gate",
      content: "Awaiting final sign-off from Bob Li.",
      metadata: {
        approvalId: "wa_1",
        status: "pending",
        gateType: "intake",
        approverId: "U2",
      },
      time: "10:25",
    },
    {
      id: "wm_3",
      seqId: 3,
      taskId: "wt_manual_1",
      role: "assistant",
      senderId: "U2",
      senderName: "Bob Li",
      content: "Looks solid, reviewing section 2 now.",
      metadata: {},
      time: "10:28",
    },
  ];

  const kernelStatus = {
    kernelOnline: true,
    engineRunning: true,
    engineStarting: false,
    agentServerUrl: "http://127.0.0.1:8090",
    sdkVersion: "1.0.0",
    hasAuthToken: true,
    hasLlmKey: true,
    llmModel: "openai/deepseek-chat",
    activeTaskIds: ["wt_manual_1"],
    lastError: null,
  };

  const noop = () => {};
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(ManualWorkspace, {
        task,
        messages,
        isLoadingMessages: false,
        approvals,
        members,
        currentUser: members[1],
        kernelStatus,
        activeLlmModel: "openai/deepseek-chat",
        sharedComponents: {
          ChatMessage,
          ToolEventRow,
          InlineDiffCard,
          InlineApprovalCard,
          EmptyThreadState,
        },
        onPauseTask: noop,
        onResumeTask: noop,
        onInterruptTask: noop,
        onUpdateVisibility: noop,
        onDeleteTask: noop,
        onApproveApproval: noop,
        onRejectApproval: noop,
        onSendComposer: noop,
      }),
    ),
  );

  assert.ok(html.includes('data-testid="manual-workspace"'));
  assert.ok(html.includes('data-testid="inline-approval-card"'));
  assert.ok(html.includes("Intake Approval Gate"));
  // MemberAvatar renders shortName and title="Name · Role"
  assert.ok(html.includes("Alice Chen · PM"));
  assert.ok(html.includes("Bob Li · Tech Lead"));
  assert.ok(html.includes(">AC<"));
  assert.ok(html.includes(">BL<"));

  // Zero coding controls
  assert.equal(html.includes('data-testid="interactive-chat-box"'), false);
  assert.equal(html.includes('data-testid="coder-metadata-strip"'), false);
  assert.equal(html.includes('data-testid="chat-input-model-pill"'), false);
  assert.equal(html.includes('data-testid="kernel-controls"'), false);
  assert.equal(html.includes('data-testid="composer-kernel-controls"'), false);
  assert.equal(html.includes('data-testid="execution-state-pill"'), false);
  assert.equal(html.includes("secret-should-not-render"), false);
  assert.equal(html.includes("oh_conv_should_not_render"), false);
  assert.equal(html.includes("openai/deepseek-chat"), false);
  assert.equal(html.includes('title="Pause"'), false);
  assert.equal(html.includes('title="Resume"'), false);
  assert.equal(html.includes('title="Stop"'), false);
});
