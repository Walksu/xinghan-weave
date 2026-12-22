import type { ApprovalItem, WeaveTask } from "../types/weave";

export interface SyncDeltaPayload {
  fullSync: boolean;
  serverCursor: string;
  tasks: WeaveTask[];
  approvals: ApprovalItem[];
  deletedTaskIds: string[];
  deletedApprovalIds: string[];
}

export interface WorkspaceCacheSnapshot {
  tasks: WeaveTask[];
  approvals: ApprovalItem[];
  cursor: string | null;
  lastSyncedAt: string | null;
}

const DB_NAME = "xinghan_weave_cache_v1";
const STORE_NAME = "workspaces";
const DB_VERSION = 1;

function makeCacheKey(baseUrl: string, userId: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "")}::${userId}`;
}

function sortTasksDesc(tasks: WeaveTask[]): WeaveTask[] {
  return [...tasks].sort((a, b) => {
    const ta = a.updatedAtIso ? Date.parse(a.updatedAtIso) : 0;
    const tb = b.updatedAtIso ? Date.parse(b.updatedAtIso) : 0;
    return tb - ta;
  });
}

function sortApprovalsDesc(approvals: ApprovalItem[]): ApprovalItem[] {
  return [...approvals].sort((a, b) => {
    const ta = a.createdAtIso ? Date.parse(a.createdAtIso) : 0;
    const tb = b.createdAtIso ? Date.parse(b.createdAtIso) : 0;
    return tb - ta;
  });
}

/**
 * Pure incremental merge following cursor + tombstone semantics:
 * - Full sync replaces local collections completely
 * - Delta sync upserts changed rows, removes tombstoned/revoked IDs, and advances cursor
 */
export function mergeSyncDelta(
  cached: WorkspaceCacheSnapshot | null,
  delta: SyncDeltaPayload,
): WorkspaceCacheSnapshot {
  const nowIso = new Date().toISOString();

  if (delta.fullSync || !cached) {
    return {
      tasks: sortTasksDesc(delta.tasks),
      approvals: sortApprovalsDesc(delta.approvals),
      cursor: delta.serverCursor,
      lastSyncedAt: nowIso,
    };
  }

  const deletedTasks = new Set(delta.deletedTaskIds);
  const taskMap = new Map<string, WeaveTask>();
  for (const t of cached.tasks) {
    if (!deletedTasks.has(t.id)) taskMap.set(t.id, t);
  }
  for (const t of delta.tasks) {
    if (!deletedTasks.has(t.id)) taskMap.set(t.id, t);
  }

  const deletedApprovals = new Set(delta.deletedApprovalIds);
  const approvalMap = new Map<string, ApprovalItem>();
  for (const a of cached.approvals) {
    if (!deletedApprovals.has(a.id)) approvalMap.set(a.id, a);
  }
  for (const a of delta.approvals) {
    if (!deletedApprovals.has(a.id)) approvalMap.set(a.id, a);
  }

  return {
    tasks: sortTasksDesc(Array.from(taskMap.values())),
    approvals: sortApprovalsDesc(Array.from(approvalMap.values())),
    cursor: delta.serverCursor,
    lastSyncedAt: nowIso,
  };
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadWorkspaceCache(
  baseUrl: string,
  userId: string,
): Promise<WorkspaceCacheSnapshot | null> {
  if (!userId) return null;
  const key = makeCacheKey(baseUrl, userId);
  const db = await openCacheDb();
  if (!db) {
    try {
      const raw = window.localStorage.getItem(`cache:${key}`);
      return raw ? (JSON.parse(raw) as WorkspaceCacheSnapshot) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as WorkspaceCacheSnapshot) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveWorkspaceCache(
  baseUrl: string,
  userId: string,
  snapshot: WorkspaceCacheSnapshot,
): Promise<void> {
  if (!userId) return;
  const key = makeCacheKey(baseUrl, userId);
  const db = await openCacheDb();
  if (!db) {
    try {
      window.localStorage.setItem(`cache:${key}`, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(snapshot, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearWorkspaceCache(
  baseUrl: string,
  userId: string,
): Promise<void> {
  if (!userId) return;
  const key = makeCacheKey(baseUrl, userId);
  const db = await openCacheDb();
  if (!db) {
    try {
      window.localStorage.removeItem(`cache:${key}`);
    } catch {
      // Ignore
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
