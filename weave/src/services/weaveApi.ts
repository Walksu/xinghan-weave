import type {
  ApprovalItem,
  CreateTaskInput,
  TaskVisibility,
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
): Promise<{ task: WeaveTask; approval: ApprovalItem }> {
  return authorizedJsonFetch<{ task: WeaveTask; approval: ApprovalItem }>(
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
): Promise<WeaveTask> {
  return authorizedJsonFetch<WeaveTask>(
    baseUrl,
    `/api/weave/tasks/${encodeURIComponent(taskId)}/feedback`,
    {
      method: "POST",
      body: JSON.stringify({ text, model }),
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
