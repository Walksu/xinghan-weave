import type {
  AgentAttachmentInput,
  ApprovalItem,
  CreateTaskInput,
  Department,
  DepartmentPluginInput,
  PostWeaveMessageInput,
  TaskVisibility,
  WeaveMessage,
  WeaveMessagesResponse,
  WeaveTask,
} from "../types/weave";
import { authorizedJsonFetch } from "./wanhuanAuth";
import type { SyncDeltaPayload } from "./weaveCache";

export async function syncWeaveDelta(
  baseUrl: string,
  sinceCursor?: string | null,
): Promise<SyncDeltaPayload> {
  const qs = sinceCursor ? `?since=${encodeURIComponent(sinceCursor)}` : "";
  return authorizedJsonFetch<SyncDeltaPayload>(
    baseUrl,
    `/api/weave/sync${qs}`,
    { method: "GET" },
  );
}

export async function fetchWeaveTasks(baseUrl: string): Promise<WeaveTask[]> {
  return authorizedJsonFetch<WeaveTask[]>(baseUrl, "/api/weave/tasks", {
    method: "GET",
  });
}

export async function createWeaveTask(
  baseUrl: string,
  input: CreateTaskInput,
): Promise<{ task: WeaveTask; approval: ApprovalItem | null }> {
  return authorizedJsonFetch<{ task: WeaveTask; approval: ApprovalItem | null }>(
    baseUrl,
    "/api/weave/tasks",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function updateWeaveTask(
  baseUrl: string,
  taskId: string,
  patch: Partial<{
    visibility: TaskVisibility;
    assigneeId: string;
    status: WeaveTask["status"];
    executionState: WeaveTask["executionState"];
    title: string;
  }>,
): Promise<WeaveTask> {
  return authorizedJsonFetch<WeaveTask>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
}

export async function deleteWeaveTask(
  baseUrl: string,
  taskId: string,
): Promise<{ id: string }> {
  return authorizedJsonFetch<{ id: string }>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function sendWeaveTaskFeedback(
  baseUrl: string,
  taskId: string,
  text: string,
  model: string,
  options?: { requeue?: boolean; attachments?: AgentAttachmentInput[] },
): Promise<WeaveTask> {
  const sanitizedAttachments: AgentAttachmentInput[] = Array.isArray(
    options?.attachments,
  )
    ? options.attachments.map((att) => ({
        name: att.name,
        type: att.type,
        size: att.size,
        isImage: Boolean(att.isImage),
        ...(att.uploadAsFile !== undefined
          ? { uploadAsFile: Boolean(att.uploadAsFile) }
          : {}),
        ...(att.dataUrl ? { dataUrl: att.dataUrl } : {}),
      }))
    : [];

  const body: {
    text: string;
    model: string;
    requeue?: boolean;
    attachments?: AgentAttachmentInput[];
  } = { text, model };

  if (options?.requeue) {
    body.requeue = true;
  }
  if (sanitizedAttachments.length > 0) {
    body.attachments = sanitizedAttachments;
  }

  return authorizedJsonFetch<WeaveTask>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}/feedback`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export async function fetchWeaveTaskMessages(
  baseUrl: string,
  taskId: string,
  options: { afterId?: number; limit?: number } = {},
): Promise<WeaveMessagesResponse> {
  const params = new URLSearchParams();
  if (typeof options.afterId === "number" && options.afterId > 0) {
    params.set("after_id", String(options.afterId));
  }
  if (typeof options.limit === "number" && options.limit > 0) {
    params.set("limit", String(options.limit));
  }
  const qs = params.toString();
  return authorizedJsonFetch<WeaveMessagesResponse>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}/messages${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export async function postWeaveTaskMessage(
  baseUrl: string,
  taskId: string,
  input: PostWeaveMessageInput,
): Promise<WeaveMessage> {
  return authorizedJsonFetch<WeaveMessage>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function fetchWeaveApprovals(
  baseUrl: string,
): Promise<ApprovalItem[]> {
  return authorizedJsonFetch<ApprovalItem[]>(baseUrl, "/api/weave/approvals", {
    method: "GET",
  });
}

export async function decideWeaveApproval(
  baseUrl: string,
  approvalId: string,
  decision: "approve" | "reject",
  note?: string,
): Promise<{ approval: ApprovalItem; task: WeaveTask | null }> {
  return authorizedJsonFetch<{ approval: ApprovalItem; task: WeaveTask | null }>(
    baseUrl,
    `/api/weave/approvals/${encodeURIComponent(approvalId)}/decision`,
    {
      method: "POST",
      body: JSON.stringify({ decision, note: note ?? "" }),
    },
  );
}

export async function fetchWeaveDeptPlugins(
  baseUrl: string,
): Promise<{ items: Department[]; canManage: boolean }> {
  return authorizedJsonFetch<{ items: Department[]; canManage: boolean }>(
    baseUrl,
    "/api/weave/dept-plugins",
    { method: "GET" },
  );
}

export async function createWeaveDeptPlugin(
  baseUrl: string,
  input: DepartmentPluginInput,
): Promise<Department> {
  return authorizedJsonFetch<Department>(baseUrl, "/api/weave/dept-plugins", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateWeaveDeptPlugin(
  baseUrl: string,
  deptId: string,
  patch: Partial<Omit<DepartmentPluginInput, "id">>,
): Promise<Department> {
  return authorizedJsonFetch<Department>(
    baseUrl,
    `/api/weave/dept-plugins/${encodeURIComponent(deptId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
}

export async function deleteWeaveDeptPlugin(
  baseUrl: string,
  deptId: string,
): Promise<{ id: string }> {
  return authorizedJsonFetch<{ id: string }>(
    baseUrl,
    `/api/weave/dept-plugins/${encodeURIComponent(deptId)}`,
    { method: "DELETE" },
  );
}
