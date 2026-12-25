import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function loadOpenHandsBundle() {
  const pkgPath = JSON.stringify(path.join(rootDir, "package.json"));
  const result = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { renderToStaticMarkup } from "react-dom/server";
        export { I18nProvider } from "./src/services/i18n.ts";
        export { weaveMessagesToOpenHandsEvents } from "./src/agents/openhands_coder/adapters/messageToOpenHandsEvents.ts";
        export {
          EVENT_GROUP_MIN_SIZE,
          groupEvents,
        } from "./src/agents/openhands_coder/logic/groupEvents.ts";
        export {
          buildActionById,
          getActionThoughtText,
          getReasoningContent,
          getThoughtSourceAction,
          splitInlineThink,
        } from "./src/agents/openhands_coder/logic/eventThoughtHelpers.ts";
        export { SecurityRisk } from "./src/agents/openhands_coder/types/ohEvents.ts";
        export { OpenHandsCoderWorkspace } from "./src/agents/openhands_coder/OpenHandsCoderWorkspace.tsx";
        export { ChatStatusIndicator } from "./src/agents/openhands_coder/components/ChatStatusIndicator.tsx";
        export { CustomChatInput } from "./src/agents/openhands_coder/components/CustomChatInput.tsx";
        export { useCoderComposerStore } from "./src/agents/openhands_coder/stores/useCoderComposerStore.ts";
        export {
          isFileImage,
          validateAttachments,
          readFileAsAttachmentInput,
        } from "./src/agents/openhands_coder/utils/fileValidation.ts";
        export { OpenHandsModal } from "./src/components/modals/OpenHandsModal.tsx";
        export { ManualWorkspace } from "./src/agents/manual/ManualWorkspace.tsx";
        export { SharedComposerShell } from "./src/agents/shared/SharedComposerShell.tsx";
        export { useWeaveStore } from "./src/hooks/useWeaveStore.ts";
        export { saveToken } from "./src/services/wanhuanAuth.ts";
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
    name: "Alice Chen",
    shortName: "AC",
    role: "Engineer",
    deptId: "code_general",
    avatarBg: "#E0E7FF",
    avatarText: "#3730A3",
  },
  {
    id: "U2",
    name: "Bob Li",
    shortName: "BL",
    role: "Reviewer",
    deptId: "code_general",
    avatarBg: "#DCFCE7",
    avatarText: "#166534",
  },
];

test("weaveMessagesToOpenHandsEvents handles actionId + legacy pairing, deduplication, Think, Reject, Error, Approval, Diff, and attribution", async () => {
  const { weaveMessagesToOpenHandsEvents } = await loadOpenHandsBundle();

  const messages = [
    {
      id: "m1",
      seqId: 1,
      taskId: "wt_oh_1",
      role: "user",
      senderId: "U1",
      senderName: "Alice Chen",
      content: "Run tests and fix bug",
      metadata: {
        attachments: [
          {
            name: "screenshot.png",
            type: "image/png",
            size: 1024,
            isImage: true,
            dataUrl: "data:image/png;base64,AAAA",
          },
          {
            name: "notes.txt",
            type: "text/plain",
            size: 64,
            isImage: false,
            textSnippet: "debug notes",
          },
        ],
      },
      time: "10:00",
    },
    // ThinkAction + ThinkObservation: ThinkAction stays in uiEvents, ThinkObservation is hidden from uiEvents
    {
      id: "m2",
      seqId: 2,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "think",
      content: "First inspect the test runner.",
      metadata: {
        kind: "think",
        eventId: "ev-think-act",
        tool: "think",
      },
      time: "10:01",
    },
    {
      id: "m3",
      seqId: 3,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "think",
      content: "Thought recorded.",
      metadata: {
        kind: "tool_observation",
        observationKind: "ThinkObservation",
        eventId: "ev-think-obs",
        actionId: "ev-think-act",
        tool: "think",
      },
      time: "10:01",
    },
    // Action + Observation paired by explicit actionId
    {
      id: "m4",
      seqId: 4,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "npm test",
      metadata: {
        kind: "tool_action",
        eventId: "ev-bash-act",
        tool: "execute_bash",
        command: "npm test",
      },
      time: "10:02",
    },
    {
      id: "m5",
      seqId: 5,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "All tests passed",
      metadata: {
        kind: "tool_observation",
        eventId: "ev-bash-obs",
        actionId: "ev-bash-act",
        tool: "execute_bash",
        exitCode: 0,
        output: "All tests passed",
      },
      time: "10:03",
    },
    // Legacy fallback pairing without actionId (pairs by canonical tool family & enriches path/command)
    {
      id: "m6",
      seqId: 6,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "file_editor",
      content: "src/app.ts",
      metadata: {
        kind: "tool_action",
        tool: "str_replace_editor",
        command: "str_replace",
        path: "src/app.ts",
      },
      time: "10:04",
    },
    {
      id: "m7",
      seqId: 7,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "file_editor",
      content: "Edited src/app.ts",
      metadata: {
        output: "Edited src/app.ts",
        status: "ok",
        tool: "file_editor",
      },
      time: "10:05",
    },
    // UserRejectObservation replacing paired action in-place
    {
      id: "m8",
      seqId: 8,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "rm -rf /tmp/build",
      metadata: {
        kind: "tool_action",
        eventId: "ev-rej-act",
        tool: "execute_bash",
        command: "rm -rf /tmp/build",
      },
      time: "10:06",
    },
    {
      id: "m9",
      seqId: 9,
      taskId: "wt_oh_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "User declined destructive cleanup",
      metadata: {
        kind: "user_reject",
        eventId: "ev-rej-obs",
        actionId: "ev-rej-act",
        tool: "execute_bash",
        rejectionReason: "User declined destructive cleanup",
      },
      time: "10:06",
    },
    // AgentErrorEvent
    {
      id: "m10",
      seqId: 10,
      taskId: "wt_oh_1",
      role: "system",
      senderId: null,
      senderName: "bash",
      content: "Command timed out",
      metadata: {
        eventKind: "AgentErrorEvent",
        tool: "bash",
        toolCallId: "tc-err-1",
      },
      time: "10:07",
    },
    // WeaveDiffEvent + WeaveApprovalEvent
    {
      id: "m11",
      seqId: 11,
      taskId: "wt_oh_1",
      role: "diff",
      senderId: null,
      senderName: "Diff",
      content: "Updated parser",
      metadata: {
        kind: "code_patch",
        files: [{ name: "src/app.ts", stats: "+2 -1", lines: [] }],
      },
      time: "10:08",
    },
    {
      id: "m12",
      seqId: 12,
      taskId: "wt_oh_1",
      role: "approval",
      senderId: null,
      senderName: "Gate",
      content: "Final approval required",
      metadata: { approvalId: "wa_1", status: "pending", approverId: "U2" },
      time: "10:09",
    },
  ];

  const res = weaveMessagesToOpenHandsEvents(messages, MEMBERS);

  // allEvents preserves every converted event (12 total)
  assert.equal(res.allEvents.length, 12);

  // uiEvents drops ThinkObservation and replaces paired actions in-place:
  // m1(user), ev-think-act, ev-bash-obs, m7(file_editor obs), ev-rej-obs, m10(AgentErrorEvent), m11(WeaveDiffEvent), m12(WeaveApprovalEvent)
  assert.equal(res.uiEvents.length, 8);
  assert.deepEqual(
    res.uiEvents.map((e) => e.id),
    ["m1", "ev-think-act", "ev-bash-obs", "m7", "ev-rej-obs", "m10", "m11", "m12"],
  );

  // Verify ThinkAction
  assert.equal(res.uiEvents[1].action.kind, "ThinkAction");
  assert.equal(res.uiEvents[1].action.thought, "First inspect the test runner.");

  // Verify actionId enrichment on bash observation
  assert.equal(res.uiEvents[2].action_id, "ev-bash-act");
  assert.equal(res.uiEvents[2].observation.kind, "ExecuteBashObservation");
  assert.equal(res.uiEvents[2].observation.command, "npm test");

  // Verify legacy fallback pairing + enrichment on file_editor observation
  assert.equal(res.uiEvents[3].action_id, "m6");
  assert.equal(res.uiEvents[3].observation.kind, "FileEditorObservation");
  assert.equal(res.uiEvents[3].observation.path, "src/app.ts");
  assert.equal(res.uiEvents[3].observation.command, "str_replace");

  // Verify UserRejectObservation replaced action in-place
  assert.equal(res.uiEvents[4].rejection_reason, "User declined destructive cleanup");
  assert.equal(res.uiEvents[4].action_id, "ev-rej-act");

  // Verify AgentErrorEvent, WeaveDiffEvent, WeaveApprovalEvent
  assert.equal(res.uiEvents[5].kind, "AgentErrorEvent");
  assert.equal(res.uiEvents[5].error, "Command timed out");
  assert.equal(res.uiEvents[6].kind, "WeaveDiffEvent");
  assert.equal(res.uiEvents[7].kind, "WeaveApprovalEvent");

  // Verify attributionByEventId with attachments
  const userAttr = res.attributionByEventId.get("m1");
  assert.equal(userAttr.senderId, "U1");
  assert.equal(userAttr.senderName, "Alice Chen");
  assert.equal(userAttr.senderMember.shortName, "AC");
  assert.equal(userAttr.attachments.length, 2);
  assert.equal(userAttr.attachments[0].name, "screenshot.png");
  assert.equal(userAttr.attachments[1].name, "notes.txt");
});

test("groupEvents and eventThoughtHelpers handle minSize, thought hoisting, reasoning folding, splitInlineThink, and group boundaries", async () => {
  const {
    EVENT_GROUP_MIN_SIZE,
    groupEvents,
    getReasoningContent,
    splitInlineThink,
    SecurityRisk,
  } = await loadOpenHandsBundle();

  assert.equal(EVENT_GROUP_MIN_SIZE, 2);

  // splitInlineThink cases
  assert.deepEqual(splitInlineThink("plain answer"), {
    reasoning: "",
    message: "plain answer",
  });
  assert.deepEqual(
    splitInlineThink("  \n<think>step 1\nstep 2</think>\n\nFinal answer"),
    { reasoning: "step 1\nstep 2", message: "Final answer" },
  );
  assert.deepEqual(splitInlineThink("<think>unclosed", { streaming: false }), {
    reasoning: "",
    message: "<think>unclosed",
  });
  assert.deepEqual(splitInlineThink("<think>partial", { streaming: true }), {
    reasoning: "partial",
    message: "",
  });

  // getReasoningContent prefers reasoning_content, falls back to thinking_blocks
  assert.equal(
    getReasoningContent({
      reasoning_content: "primary reasoning",
      thinking_blocks: [{ type: "thinking", thinking: "ignored", signature: "" }],
    }),
    "primary reasoning",
  );
  assert.equal(
    getReasoningContent({
      reasoning_content: null,
      thinking_blocks: [
        { type: "thinking", thinking: "block A", signature: "s1" },
        { type: "thinking", thinking: "block B", signature: "s2" },
      ],
    }),
    "block A\n\nblock B",
  );

  const makeBashAction = (id, opts = {}) => ({
    id,
    timestamp: "2026-12-25T10:00:00Z",
    source: "agent",
    thought: opts.thought ? [{ type: "text", text: opts.thought }] : [],
    reasoning_content: opts.reasoning ?? null,
    thinking_blocks: opts.thinkingBlocks ?? [],
    action: {
      kind: "ExecuteBashAction",
      command: "echo hi",
      is_input: false,
      timeout: null,
      reset: false,
    },
    tool_name: "execute_bash",
    tool_call_id: `tc-${id}`,
    tool_call: {
      id: `tc-${id}`,
      type: "function",
      function: { name: "execute_bash", arguments: "{}" },
    },
    llm_response_id: id,
    security_risk: SecurityRisk.LOW,
  });

  const events = [
    // Run of 1 before MessageEvent -> emitted as single because minSize = 2
    makeBashAction("a1"),
    {
      id: "msg-break",
      timestamp: "2026-12-25T10:00:01Z",
      source: "user",
      llm_message: { role: "user", content: [{ type: "text", text: "Continue" }] },
      activated_skills: [],
      extended_content: [],
    },
    // Run of 2 with thought hoisting on a2 + reasoning folding on a3
    makeBashAction("a2", { thought: "Checking workspace status" }),
    makeBashAction("a3", {
      thinkingBlocks: [{ type: "thinking", thinking: "Deep check", signature: "s" }],
    }),
    // Approval breaks the group
    {
      id: "appr-break",
      timestamp: "2026-12-25T10:00:02Z",
      source: "system",
      kind: "WeaveApprovalEvent",
      message: {
        id: "wm_appr",
        seqId: 1,
        taskId: "t1",
        role: "approval",
        senderName: "Gate",
        content: "Approve?",
        metadata: {},
        time: "10:00",
      },
    },
    // Assistant MessageEvent with <think>...</think> folds reasoning into a group before single message
    {
      id: "msg-think",
      timestamp: "2026-12-25T10:00:03Z",
      source: "agent",
      llm_message: {
        role: "assistant",
        content: [{ type: "text", text: "<think>Consider edge cases</think>Done!" }],
      },
      activated_skills: [],
      extended_content: [],
    },
    // Diff breaks group, FinishAction is single
    {
      id: "diff-break",
      timestamp: "2026-12-25T10:00:04Z",
      source: "system",
      kind: "WeaveDiffEvent",
      message: {
        id: "wm_diff",
        seqId: 2,
        taskId: "t1",
        role: "diff",
        senderName: "Diff",
        content: "Patch",
        metadata: { files: [] },
        time: "10:00",
      },
    },
    {
      id: "finish-1",
      timestamp: "2026-12-25T10:00:05Z",
      source: "agent",
      thought: [],
      reasoning_content: null,
      thinking_blocks: [],
      action: { kind: "FinishAction", message: "All finished" },
      tool_name: "finish",
      tool_call_id: "tc-fin",
      tool_call: { id: "tc-fin", type: "function", function: { name: "finish", arguments: "{}" } },
      llm_response_id: "finish-1",
      security_risk: SecurityRisk.LOW,
    },
  ];

  const grouped = groupEvents(events, EVENT_GROUP_MIN_SIZE);

  // Expected sequence:
  // 0: single (a1)
  // 1: single (msg-break)
  // 2: thought (a2)
  // 3: group ([a2, a3], reasoning: [Deep check])
  // 4: single (appr-break)
  // 5: group ([], reasoning: [Consider edge cases])
  // 6: single (msg-think)
  // 7: single (diff-break)
  // 8: single (finish-1)
  assert.deepEqual(
    grouped.map((item) => item.kind),
    ["single", "single", "thought", "group", "single", "group", "single", "single", "single"],
  );
  assert.equal(grouped[2].action.id, "a2");
  assert.equal(grouped[3].events.length, 2);
  assert.equal(grouped[3].reasoning[0].text, "Deep check");
  assert.equal(grouped[5].events.length, 0);
  assert.equal(grouped[5].reasoning[0].text, "Consider edge cases");
  assert.equal(grouped[8].event.id, "finish-1");
});

test("OpenHandsCoderWorkspace renders CollapsibleThinking, EventGroup, user attribution, status, chat box, approval, and diff cards", async () => {
  const {
    React,
    renderToStaticMarkup,
    I18nProvider,
    OpenHandsCoderWorkspace,
    InlineApprovalCard,
    InlineDiffCard,
    ChatMessage,
    ToolEventRow,
    EmptyThreadState,
  } = await loadOpenHandsBundle();

  const task = {
    id: "wt_coder_1",
    title: "Implement Parser Fix",
    deptId: "code_general",
    deptLabel: "Engineering",
    agentType: "openhands_coder",
    engineLabel: "OpenHands",
    status: "needs_approval",
    visibility: "dept",
    creatorId: "U1",
    assigneeId: "U1",
    collaboratorIds: ["U1", "U2"],
    updatedAt: "10:15",
    diffStats: "+12 -4",
    repoPath: "D:\\repos\\weave",
    ohConversationId: "conv_123",
    executionState: "running",
    branch: "main",
    ohSessionUrl: null,
    phases: [],
    codeArtifact: null,
    prdArtifact: null,
  };

  const approvals = [
    {
      id: "wa_coder_1",
      taskId: "wt_coder_1",
      title: "Final Code Review Gate",
      deptLabel: "Engineering",
      requester: "Alice Chen",
      approverId: "U2",
      time: "10:14",
      summary: "Approve parser changes",
      evidence: ["npm test: 21/21"],
      status: "pending",
      gateType: "final",
    },
  ];

  const messages = [
    {
      id: "cm1",
      seqId: 1,
      taskId: "wt_coder_1",
      role: "user",
      senderId: "U1",
      senderName: "Alice Chen",
      content: "Fix edge case in parser and run tests.",
      metadata: {},
      time: "10:00",
    },
    // TaskTrackerAction (with reasoningContent) + TaskTrackerObservation ("plan") -> top-level CollapsibleThinking
    {
      id: "cm2",
      seqId: 2,
      taskId: "wt_coder_1",
      role: "tool",
      senderId: null,
      senderName: "task_tracker",
      content: "Plan tasks",
      metadata: {
        kind: "tool_action",
        eventId: "ev-plan-act",
        actionKind: "TaskTrackerAction",
        tool: "task_tracker",
        command: "plan",
        reasoningContent: "Breaking down parser fix into small steps.",
        taskList: [{ title: "Inspect parser", notes: "Check quotes", status: "done" }],
      },
      time: "10:01",
    },
    {
      id: "cm3",
      seqId: 3,
      taskId: "wt_coder_1",
      role: "tool",
      senderId: null,
      senderName: "task_tracker",
      content: "Plan updated",
      metadata: {
        kind: "tool_observation",
        eventId: "ev-plan-obs",
        actionId: "ev-plan-act",
        observationKind: "TaskTrackerObservation",
        tool: "task_tracker",
        command: "plan",
        taskList: [{ title: "Inspect parser", notes: "Check quotes", status: "done" }],
      },
      time: "10:01",
    },
    // Consecutive tool observations -> EventGroup
    {
      id: "cm4",
      seqId: 4,
      taskId: "wt_coder_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "pytest",
      metadata: {
        kind: "tool_action",
        eventId: "ev-bash-1",
        tool: "execute_bash",
        command: "pytest",
      },
      time: "10:02",
    },
    {
      id: "cm5",
      seqId: 5,
      taskId: "wt_coder_1",
      role: "tool",
      senderId: null,
      senderName: "bash",
      content: "23 passed",
      metadata: {
        kind: "tool_observation",
        eventId: "ev-bash-1-obs",
        actionId: "ev-bash-1",
        tool: "execute_bash",
        exitCode: 0,
        output: "23 passed",
      },
      time: "10:03",
    },
    // Diff & Approval cards
    {
      id: "cm6",
      seqId: 6,
      taskId: "wt_coder_1",
      role: "diff",
      senderId: null,
      senderName: "CodePatch",
      content: "Parser patch",
      metadata: {
        kind: "code_patch",
        diffStats: "+12 -4",
        files: [
          {
            name: "parser.py",
            stats: "+12 -4",
            lines: [{ type: "add", text: "+ return parsed" }],
          },
        ],
      },
      time: "10:10",
    },
    {
      id: "cm7",
      seqId: 7,
      taskId: "wt_coder_1",
      role: "approval",
      senderId: null,
      senderName: "Gate",
      content: "Please review and approve.",
      metadata: {
        approvalId: "wa_coder_1",
        status: "pending",
        gateType: "final",
        approverId: "U2",
      },
      time: "10:14",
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
    activeTaskIds: ["wt_coder_1"],
    lastError: null,
  };

  const noop = () => {};
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(OpenHandsCoderWorkspace, {
        task,
        messages,
        isLoadingMessages: false,
        approvals,
        members: MEMBERS,
        currentUser: MEMBERS[1],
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

  assert.ok(html.includes('data-testid="openhands-coder-workspace"'));
  assert.ok(html.includes('data-testid="collapsible-thinking"'));
  assert.ok(html.includes('data-testid="event-group"'));
  assert.ok(html.includes('data-testid="user-message-attribution"'));
  assert.ok(html.includes('data-testid="chat-status-indicator"'));
  assert.ok(html.includes('data-testid="interactive-chat-box"'));
  assert.ok(html.includes('data-testid="inline-approval-card"'));
  assert.ok(html.includes('data-testid="inline-diff-card"'));
  assert.ok(html.includes("Alice Chen"));

  // Empty awaiting_intake task must NOT show a duplicate floating status pill in the canvas
  const intakeEmptyHtml = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "zh-CN" },
      React.createElement(OpenHandsCoderWorkspace, {
        task: {
          ...task,
          executionState: "awaiting_intake",
          status: "needs_approval",
        },
        messages: [],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: { ...kernelStatus, engineRunning: false, activeTaskIds: [] },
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
  assert.equal(intakeEmptyHtml.includes('data-testid="chat-status-indicator"'), false);
});

function createHookRunner(React, fn, options = {}) {
  const runEffects = Boolean(options.runEffects);
  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const hooks = [];
  let index = 0;
  let pendingEffects = [];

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
    useEffect(effect, deps) {
      const i = index++;
      if (!runEffects) return;
      const prev = hooks[i];
      if (!prev || deps === undefined || depsChanged(prev.deps, deps)) {
        pendingEffects.push({ i, effect, deps });
      }
    },
    useLayoutEffect() {},
    useSyncExternalStore(subscribe, getSnapshot) {
      const i = index++;
      hooks[i] = getSnapshot();
      return hooks[i];
    },
    useDebugValue() {},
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
      pendingEffects = [];
      let out;
      try {
        out = fn(...args);
      } finally {
        internals.H = prevH;
      }
      for (const entry of pendingEffects) {
        if (typeof hooks[entry.i]?.cleanup === "function") {
          hooks[entry.i].cleanup();
        }
        const cleanup = entry.effect();
        hooks[entry.i] = { deps: entry.deps, cleanup };
      }
      return out;
    },
  };
}

function findElementByTestId(node, testId) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElementByTestId(child, testId);
      if (found) return found;
    }
    return null;
  }
  if (node.props?.["data-testid"] === testId) return node;
  if (node.props?.children) {
    return findElementByTestId(node.props.children, testId);
  }
  return null;
}

function findElementByType(node, targetType) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElementByType(child, targetType);
      if (found) return found;
    }
    return null;
  }
  if (node.type === targetType) return node;
  if (node.props?.children) {
    return findElementByType(node.props.children, targetType);
  }
  return null;
}

test("sendComposerFeedback rethrows API errors after showToast and ManualWorkspace preserves draft on failure", async () => {
  const {
    React,
    useWeaveStore,
    saveToken,
    ManualWorkspace,
    SharedComposerShell,
    InlineApprovalCard,
    InlineDiffCard,
    ChatMessage,
    ToolEventRow,
    EmptyThreadState,
  } = await loadOpenHandsBundle();

  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  const storageMap = new Map();
  const timers = [];

  globalThis.window = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    },
    setTimeout: (cb, ms) => {
      const id = timers.length + 1;
      timers.push({ id, cb, ms });
      return id;
    },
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
    saveToken("tok_composer_test");

    const taskFixture = {
      id: "wt_composer_err",
      title: "Draft Preservation Task",
      deptId: "code_general",
      deptLabel: "Engineering",
      agentType: "manual",
      engineLabel: "Manual",
      status: "running",
      visibility: "dept",
      creatorId: "U1",
      assigneeId: "U1",
      collaboratorIds: ["U1"],
      updatedAt: "11:00",
      diffStats: "",
      branch: null,
      ohSessionUrl: null,
      phases: [],
      codeArtifact: null,
      prdArtifact: null,
    };

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith("/api/weave/tasks") && init.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: { task: taskFixture, approval: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.endsWith(`/api/weave/tasks/${taskFixture.id}/feedback`)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Feedback gateway failure",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    // 1. Verify useWeaveStore().sendComposerFeedback calls showToast AND rethrows on API error
    const storeRunner = createHookRunner(React, () => useWeaveStore());
    let store = storeRunner.render();
    await store.createTask({
      title: taskFixture.title,
      deptId: "code_general",
      agentType: "manual",
      gatePolicy: "final_only",
      visibility: "dept",
      assigneeId: "U1",
      description: "Test task",
    });
    store = storeRunner.render();
    assert.equal(store.selectedTask?.id, taskFixture.id);

    await assert.rejects(
      () => store.sendComposerFeedback("Draft that must be preserved", "manual"),
      /Feedback gateway failure/,
    );
    store = storeRunner.render();
    assert.equal(store.toastMsg, "Feedback gateway failure");

    // 2. Verify ManualWorkspace awaits onSendComposer before clearing composerText
    let shouldFail = true;
    let sendCalls = 0;
    const noop = () => {};
    const makeWorkspaceProps = () => ({
      task: taskFixture,
      messages: [],
      isLoadingMessages: false,
      approvals: [],
      members: MEMBERS,
      currentUser: MEMBERS[0],
      kernelStatus: null,
      activeLlmModel: "manual",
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
      onSendComposer: async () => {
        sendCalls += 1;
        if (shouldFail) {
          throw new Error("Feedback gateway failure");
        }
      },
    });

    const manualRunner = createHookRunner(React, (props) =>
      ManualWorkspace(props),
    );
    let tree = manualRunner.render(makeWorkspaceProps());
    let composer = findElementByType(tree, SharedComposerShell);
    assert.ok(composer, "ManualWorkspace must render SharedComposerShell");
    assert.equal(composer.props.value, "");

    composer.props.onChange("Important unsent feedback");
    tree = manualRunner.render(makeWorkspaceProps());
    composer = findElementByType(tree, SharedComposerShell);
    assert.equal(composer.props.value, "Important unsent feedback");

    // Submit while onSendComposer rejects -> draft MUST remain intact
    await composer.props.onSubmit();
    assert.equal(sendCalls, 1);
    tree = manualRunner.render(makeWorkspaceProps());
    composer = findElementByType(tree, SharedComposerShell);
    assert.equal(composer.props.value, "Important unsent feedback");

    // Submit once onSendComposer resolves -> draft MUST be cleared
    shouldFail = false;
    await composer.props.onSubmit();
    assert.equal(sendCalls, 2);
    tree = manualRunner.render(makeWorkspaceProps());
    composer = findElementByType(tree, SharedComposerShell);
    assert.equal(composer.props.value, "");
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test("ChatStatusIndicator renders all executionState branches including awaiting_intake, queued, needs_intervention, awaiting_review", async () => {
  const { React, renderToStaticMarkup, I18nProvider, ChatStatusIndicator } =
    await loadOpenHandsBundle();

  const cases = [
    ["awaiting_intake", "Awaiting intake"],
    ["queued", "Queued · Waiting for worker..."],
    ["running", "Agent is running..."],
    ["paused", "Paused"],
    ["needs_intervention", "Needs intervention"],
    ["awaiting_review", "Awaiting review"],
    ["error", "Execution error"],
  ];

  for (const [executionState, expectedLabel] of cases) {
    const html = renderToStaticMarkup(
      React.createElement(
        I18nProvider,
        { lang: "en-US" },
        React.createElement(ChatStatusIndicator, {
          task: { id: "wt_1", status: "running", executionState },
          kernelStatus: {
            kernelOnline: true,
            engineRunning: true,
            engineStarting: false,
            agentServerUrl: "http://127.0.0.1:8090",
            sdkVersion: "1.0.0",
            hasAuthToken: true,
            hasLlmKey: true,
            llmModel: "auto",
            activeTaskIds: [],
            lastError: null,
          },
        }),
      ),
    );
    assert.ok(
      html.includes(expectedLabel),
      `Expected ChatStatusIndicator for executionState="${executionState}" to include "${expectedLabel}", got: ${html}`,
    );
  }
});

test("OpenHandsCoderWorkspace suppresses live-thinking when paused/needs_intervention, supports senderName fallback attribution, and OpenHandsModal renders gracefully", async () => {
  const {
    React,
    renderToStaticMarkup,
    I18nProvider,
    OpenHandsCoderWorkspace,
    OpenHandsModal,
    InlineApprovalCard,
    InlineDiffCard,
    ChatMessage,
    ToolEventRow,
    EmptyThreadState,
  } = await loadOpenHandsBundle();

  const noop = () => {};
  const sharedComponents = {
    ChatMessage,
    ToolEventRow,
    InlineDiffCard,
    InlineApprovalCard,
    EmptyThreadState,
  };

  const pausedHtml = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(OpenHandsCoderWorkspace, {
        task: {
          id: "wt_paused",
          title: "Paused Task",
          deptId: "code_general",
          deptLabel: "Engineering",
          agentType: "openhands_coder",
          engineLabel: "OpenHands",
          status: "running",
          visibility: "dept",
          creatorId: "U1",
          assigneeId: "U1",
          collaboratorIds: ["U1"],
          updatedAt: "10:15",
          diffStats: "",
          repoPath: "D:\\repos\\weave",
          ohConversationId: "conv_paused",
          executionState: "paused",
          branch: null,
          ohSessionUrl: null,
          phases: [],
          codeArtifact: null,
          prdArtifact: null,
        },
        messages: [
          {
            id: "m_name_fallback",
            seqId: 1,
            taskId: "wt_paused",
            role: "user",
            senderId: null,
            senderName: "Bob Li",
            content: "Check this diff",
            metadata: {},
            time: "10:10",
          },
          {
            id: "m_diff_fail",
            seqId: 2,
            taskId: "wt_paused",
            role: "diff",
            senderId: null,
            senderName: "CodePatch",
            content: "Failing test diff",
            metadata: {
              kind: "code_patch",
              testStatus: "2 tests failed",
              files: [{ name: "a.ts", stats: "+1 -1", lines: [] }],
            },
            time: "10:11",
          },
        ],
        isLoadingMessages: false,
        approvals: [],
        members: MEMBERS,
        currentUser: MEMBERS[0],
        kernelStatus: {
          kernelOnline: true,
          engineRunning: true,
          engineStarting: false,
          agentServerUrl: "http://127.0.0.1:8090",
          sdkVersion: "1.0.0",
          hasAuthToken: true,
          hasLlmKey: true,
          llmModel: "auto",
          activeTaskIds: ["wt_paused"],
          lastError: null,
        },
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

  assert.equal(pausedHtml.includes('data-testid="live-thinking"'), false);
  assert.ok(pausedHtml.includes("Bob Li · Reviewer"));
  assert.ok(pausedHtml.includes(">BL<"));
  assert.ok(pausedHtml.includes("bg-[#FEF2F2] text-[#B42318] border-[#FECACA]"));

  const modalHtml = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { lang: "en-US" },
      React.createElement(OpenHandsModal, {
        open: true,
        task: null,
        onClose: noop,
        onNotify: noop,
      }),
    ),
  );
  assert.ok(modalHtml.includes("Headless OpenHands Engine"));
  assert.ok(modalHtml.includes("Offline"));
  assert.ok(modalHtml.includes('aria-label="Close"'));
  assert.equal(modalHtml.includes(":3000"), false);
});

test("CustomChatInput preserves history navigation across ArrowUp -> ArrowUp -> ArrowDown -> ArrowDown", async () => {
  const { React, CustomChatInput, useCoderComposerStore } =
    await loadOpenHandsBundle();

  const taskId = "wt_hist_nav";
  useCoderComposerStore.getState().resetTaskComposer(taskId);

  const mockEditable = {
    _text: "",
    innerHTML: "",
    scrollTop: 0,
    scrollHeight: 20,
    clientHeight: 20,
    focus() {},
    get textContent() {
      return this._text;
    },
    set textContent(v) {
      this._text = String(v ?? "");
    },
    get innerText() {
      return this._text;
    },
    set innerText(v) {
      this._text = String(v ?? "");
    },
  };

  const runner = createHookRunner(React, (props) => CustomChatInput(props), {
    runEffects: true,
  });
  const baseProps = {
    taskId,
    effectiveModel: "auto",
    sentHistory: ["cmd1", "cmd2", "cmd3"],
    onSubmit: () => {},
  };

  let tree = runner.render(baseProps);
  let inputNode = findElementByTestId(tree, "chat-input");
  assert.ok(inputNode);
  inputNode.props.ref.current = mockEditable;
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");

  const makeKeyEvent = (key) => ({
    key,
    keyCode: key === "ArrowUp" ? 38 : 40,
    shiftKey: false,
    nativeEvent: { isComposing: false },
    preventDefault() {},
  });

  // 1st ArrowUp -> cmd3
  inputNode.props.onKeyDown(makeKeyEvent("ArrowUp"));
  assert.equal(mockEditable.textContent, "cmd3");
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");
  assert.equal(mockEditable.textContent, "cmd3");

  // 2nd ArrowUp -> cmd2 (previously stuck on cmd3!)
  inputNode.props.onKeyDown(makeKeyEvent("ArrowUp"));
  assert.equal(mockEditable.textContent, "cmd2");
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");

  // 3rd ArrowUp -> cmd1
  inputNode.props.onKeyDown(makeKeyEvent("ArrowUp"));
  assert.equal(mockEditable.textContent, "cmd1");
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");

  // ArrowDown -> cmd2
  inputNode.props.onKeyDown(makeKeyEvent("ArrowDown"));
  assert.equal(mockEditable.textContent, "cmd2");
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");

  // ArrowDown -> cmd3
  inputNode.props.onKeyDown(makeKeyEvent("ArrowDown"));
  assert.equal(mockEditable.textContent, "cmd3");
  tree = runner.render(baseProps);
  inputNode = findElementByTestId(tree, "chat-input");

  // ArrowDown past newest -> restores initial empty draft ""
  inputNode.props.onKeyDown(makeKeyEvent("ArrowDown"));
  assert.equal(mockEditable.textContent, "");
});

test("AgentErrorEvent resolves tool_name from meta.code when meta.tool is absent and senderName is AgentErrorEvent", async () => {
  const { weaveMessagesToOpenHandsEvents } = await loadOpenHandsBundle();

  const res = weaveMessagesToOpenHandsEvents(
    [
      {
        id: "err_code_1",
        seqId: 1,
        taskId: "wt_err",
        role: "system",
        senderId: null,
        senderName: "AgentErrorEvent",
        content: "Authentication expired",
        metadata: {
          eventKind: "AgentErrorEvent",
          code: "ACPAuthRequired",
          toolCallId: "tc-auth-1",
        },
        time: "12:00",
      },
      {
        id: "err_code_2",
        seqId: 2,
        taskId: "wt_err",
        role: "system",
        senderId: null,
        senderName: "AgentErrorEvent",
        content: "Generic agent failure",
        metadata: {
          eventKind: "AgentErrorEvent",
          toolCallId: "tc-gen-1",
        },
        time: "12:01",
      },
    ],
    MEMBERS,
  );

  assert.equal(res.uiEvents[0].kind, "AgentErrorEvent");
  assert.equal(res.uiEvents[0].tool_name, "ACPAuthRequired");
  assert.equal(res.uiEvents[1].kind, "AgentErrorEvent");
  assert.equal(res.uiEvents[1].tool_name, "agent");
});

test("fileValidation treats image/bmp consistently across isFileImage, validateAttachments, and readFileAsAttachmentInput", async () => {
  const { isFileImage, validateAttachments, readFileAsAttachmentInput } =
    await loadOpenHandsBundle();

  const bmpFile = new File([new Uint8Array([0x42, 0x4d, 0x00])], "sample.bmp", {
    type: "image/bmp",
  });

  assert.equal(isFileImage(bmpFile), false);

  const validation = validateAttachments([bmpFile], [], [], "en-US");
  assert.equal(validation.isValid, true);

  const payload = await readFileAsAttachmentInput(bmpFile, { lang: "en-US" });
  assert.equal(payload.isImage, false);
  assert.equal(payload.dataUrl, undefined);
  assert.equal(payload.name, "sample.bmp");
});
