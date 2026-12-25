import type { WeaveTask } from "../types/weave";

export type RecencyGroupKey = "today" | "yesterday" | "earlier";

export interface TaskRecencyGroup {
  key: RecencyGroupKey;
  labelZh: string;
  labelEn: string;
  tasks: WeaveTask[];
}

function startOfLocalDay(tsMs: number): number {
  const d = new Date(tsMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function classifyTaskRecency(
  task: Pick<WeaveTask, "updatedAtIso" | "createdAtIso">,
  nowMs: number = Date.now(),
): RecencyGroupKey {
  const rawIso = task.updatedAtIso || task.createdAtIso;
  if (!rawIso) return "earlier";
  const parsed = Date.parse(rawIso);
  if (!Number.isFinite(parsed)) return "earlier";

  const d = new Date(nowMs);
  const todayStart = startOfLocalDay(nowMs);
  const yesterdayStart = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - 1,
  ).getTime();
  if (parsed >= todayStart) return "today";
  if (parsed >= yesterdayStart) return "yesterday";
  return "earlier";
}

export function groupTasksByRecency(
  tasks: WeaveTask[],
  nowMs: number = Date.now(),
): TaskRecencyGroup[] {
  const buckets: Record<RecencyGroupKey, WeaveTask[]> = {
    today: [],
    yesterday: [],
    earlier: [],
  };

  const sorted = [...tasks].sort((a, b) => {
    const ta = Date.parse(a.updatedAtIso || a.createdAtIso || "") || 0;
    const tb = Date.parse(b.updatedAtIso || b.createdAtIso || "") || 0;
    return tb - ta;
  });

  for (const task of sorted) {
    buckets[classifyTaskRecency(task, nowMs)].push(task);
  }

  const ordered: TaskRecencyGroup[] = [
    { key: "today", labelZh: "今天", labelEn: "Today", tasks: buckets.today },
    {
      key: "yesterday",
      labelZh: "昨天",
      labelEn: "Yesterday",
      tasks: buckets.yesterday,
    },
    {
      key: "earlier",
      labelZh: "更早",
      labelEn: "Earlier",
      tasks: buckets.earlier,
    },
  ];

  return ordered.filter((g) => g.tasks.length > 0);
}
