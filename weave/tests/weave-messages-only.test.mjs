import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function loadWorkspacesBundle() {
  const pkgPath = JSON.stringify(path.join(rootDir, "package.json"));
  const result = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { renderToStaticMarkup } from "react-dom/server";
        export { I18nProvider } from "./src/services/i18n.ts";
        export { ManualWorkspace } from "./src/agents/manual/ManualWorkspace.tsx";
        export { OpenHandsCoderWorkspace } from "./src/agents/openhands_coder/OpenHandsCoderWorkspace.tsx";
        export { TaskDetailView } from "./src/components/views/TaskDetailView.tsx";
        export { weaveMessagesToOpenHandsEvents } from "./src/agents/openhands_coder/adapters/messageToOpenHandsEvents.ts";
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

const MEMBERS = [
  {
    id: "U1",
    name: "Alice",
    shortName: "AL",
    role: "PM",
    deptId: "product_writing",
    avatarBg: "#E0E7FF",
    avatarText: "#3730A3",
  },
  {
    id: "U2",
    name: "Bob",
    shortName: "BO",
    role: "Engineer",
    deptId: "code_general",
    avatarBg: "#DCFCE7",
    avatarText: "#166534",
  },
];

function makeLegacyPhaseTask(agentType) {
  return {
    id: `wt_legacy_${agentType}`,
    title: "Legacy Phase Task",
    deptId: "code_general",
    deptLabel: "Engineering",
    agentType,
    engineLabel: agentType === "openhands_coder" ? "OpenHands" : "Manual",
    status: "running",
    visibility: "dept",
    creatorId: "U1",
    assigneeId: "U2",
    collaboratorIds: ["U1", "U2"],
    updatedAt: "11:00",
    diffStats: "+5 -2",
    repoPath: "D:\\repos\\legacy",
    ohConversationId: null,
    executionState: "idle",
    branch: null,
    ohSessionUrl: null,
    phases: [
      {
        key: "phase_1",
        label: "LEGACY_PHASE_SENTINEL_LABEL",
        status: "done",
        dept: "Engineering",
        actorName: "LEGACY_PHASE_SENTINEL_ACTOR",
        summary: "LEGACY_PHASE_SENTINEL_SUMMARY",
        time: "10:50",
        duration: "12s",
        tokens: "1.2k",
        artifactType: "code_patch",
        traces: [
          {
            tool: "LEGACY_PHASE_SENTINEL_TOOL",
            detail: "LEGACY_PHASE_SENTINEL_TRACE",
            ms: "50ms",
          },
        ],
      },
    ],
    codeArtifact: null,
    prdArtifact: null,
  };
}

function collectFilesRecursive(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

test("ManualWorkspace, OpenHandsCoderWorkspace, and TaskDetailView render empty-thread-state and ignore legacy phases when messages=[]", async () => {
  const {
    React,
    renderToStaticMarkup,
    I18nProvider,
    ManualWorkspace,
    OpenHandsCoderWorkspace,
    TaskDetailView,
    weaveMessagesToOpenHandsEvents,
    InlineApprovalCard,
    InlineDiffCard,
    ChatMessage,
    ToolEventRow,
    EmptyThreadState,
  } = await loadWorkspacesBundle();

  const noop = () => {};
  const sharedComponents = {
    ChatMessage,
    ToolEventRow,
    InlineDiffCard,
    InlineApprovalCard,
    EmptyThreadState,
  };

  const manualTask = makeLegacyPhaseTask("manual");
  const coderTask = makeLegacyPhaseTask("openhands_coder");

  // Converter itself never synthesizes from task.phases when messages=[]
  const converted = weaveMessagesToOpenHandsEvents([], MEMBERS);
  assert.equal(converted.allEvents.length, 0);
  assert.equal(converted.uiEvents.length, 0);
  assert.equal(JSON.stringify(converted).includes("LEGACY_PHASE_SENTINEL"), false);

  const renderManual = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(ManualWorkspace, {
        task: manualTask,
        messages: [],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: null,
        activeLlmModel: "auto",
        sharedComponents,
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

  const renderCoder = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(OpenHandsCoderWorkspace, {
        task: coderTask,
        messages: [],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: null,
        activeLlmModel: "auto",
        sharedComponents,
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

  const renderDetailManual = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(TaskDetailView, {
        task: manualTask,
        messages: [],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: null,
        activeLlmModel: "auto",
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

  const renderDetailCoder = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(TaskDetailView, {
        task: coderTask,
        messages: [],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: null,
        activeLlmModel: "auto",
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

  for (const html of [
    renderManual,
    renderCoder,
    renderDetailManual,
    renderDetailCoder,
  ]) {
    assert.ok(html.includes('data-testid="empty-thread-state"'));
    assert.equal(html.includes("LEGACY_PHASE_SENTINEL"), false);
  }
});

test("Multi-member attribution (Alice, Bob) renders distinct member avatars/names in both manual and openhands_coder views", async () => {
  const {
    React,
    renderToStaticMarkup,
    I18nProvider,
    TaskDetailView,
  } = await loadWorkspacesBundle();

  const noop = () => {};
  const messages = [
    {
      id: "mm_1",
      seqId: 1,
      taskId: "wt_multi",
      role: "user",
      senderId: "U1",
      senderName: "Alice",
      content: "Alice starts the discussion.",
      metadata: {},
      time: "09:00",
    },
    {
      id: "mm_2",
      seqId: 2,
      taskId: "wt_multi",
      role: "user",
      senderId: "U2",
      senderName: "Bob",
      content: "Bob adds engineering constraints.",
      metadata: {},
      time: "09:05",
    },
  ];

  for (const agentType of ["manual", "openhands_coder"]) {
    const html = renderToStaticMarkup(
      React.createElement(
        I18nProvider,
        { lang: "en-US" },
        React.createElement(TaskDetailView, {
          task: {
            ...makeLegacyPhaseTask(agentType),
            id: "wt_multi",
            phases: [],
          },
          messages,
          isLoadingMessages: false,
          approvals: [],
          members: MEMBERS,
          currentUser: MEMBERS[0],
          kernelStatus: null,
          activeLlmModel: "auto",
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

    assert.ok(html.includes("Alice"), `${agentType} view should render Alice`);
    assert.ok(html.includes("Bob"), `${agentType} view should render Bob`);
    assert.ok(html.includes(">AL<"), `${agentType} view should render Alice avatar shortName`);
    assert.ok(html.includes(">BO<"), `${agentType} view should render Bob avatar shortName`);
    assert.ok(html.includes('title="Alice · PM"'));
    assert.ok(html.includes('title="Bob · Engineer"'));
    assert.ok(html.includes("Alice starts the discussion."));
    assert.ok(html.includes("Bob adds engineering constraints."));
  }
});

test("Filesystem scan verifies ZERO :3000 OpenHands Web UI links in OpenHandsModal, TaskDetailView, and src/agents/openhands_coder/**", () => {
  const filesToScan = [
    path.join(rootDir, "src/components/modals/OpenHandsModal.tsx"),
    path.join(rootDir, "src/components/views/TaskDetailView.tsx"),
    ...collectFilesRecursive(path.join(rootDir, "src/agents/openhands_coder")),
  ];

  assert.ok(filesToScan.length > 5, "Expected openhands_coder files to scan");

  const forbiddenPatterns = ["localhost:3000", ":3000", "conversations/new"];
  for (const filePath of filesToScan) {
    const content = fs.readFileSync(filePath, "utf8");
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        content.includes(pattern),
        false,
        `Forbidden OpenHands Web UI link pattern "${pattern}" found in ${path.relative(rootDir, filePath)}`,
      );
    }
  }
});
