import React from "react";
import { CheckCircle2, Circle, Clock, ListTodo } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import type {
  ObservationEvent,
  TaskItem as TaskItemType,
  TaskTrackerObservation,
} from "../types/ohEvents";
import { cn } from "../utils/cn";

export interface TaskItemProps {
  task: TaskItemType;
}

export function TaskItem({ task }: TaskItemProps) {
  const { t } = useI18n();

  const icon = React.useMemo(() => {
    switch (task.status) {
      case "todo":
        return <Circle className="h-4 w-4 text-muted" />;
      case "in_progress":
        return <Clock className="h-4 w-4 text-info" />;
      case "done":
        return <CheckCircle2 className="h-4 w-4 text-status-success" />;
      default:
        return <Circle className="h-4 w-4 text-muted" />;
    }
  }, [task.status]);

  const isDoneStatus = task.status === "done";

  return (
    <div
      className="flex w-full items-start gap-3 px-4 py-2"
      data-name="item"
    >
      <div className="mt-0.5 shrink-0">{icon}</div>
      <div className="flex min-w-0 flex-col items-start justify-center leading-5 font-normal">
        <span
          className={cn(
            "text-xs text-foreground break-words",
            isDoneStatus && "text-muted line-through",
          )}
        >
          {task.title}
        </span>
        {task.notes && (
          <span className="text-3xs text-muted break-words">
            {t("备注", "Notes")}: {task.notes}
          </span>
        )}
      </div>
    </div>
  );
}

export interface TaskListSectionProps {
  taskList: TaskItemType[];
}

export function TaskListSection({ taskList }: TaskListSectionProps) {
  const { t } = useI18n();

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border bg-surface-raised px-3">
        <ListTodo className="h-4 w-4 shrink-0 text-muted" />
        <span className="text-2xs font-medium tracking-wide text-foreground">
          {t("任务清单", "Tasks")}
        </span>
        <span className="ml-auto font-mono-code text-3xs text-muted">
          {taskList.filter((item) => item.status === "done").length}/
          {taskList.length}
        </span>
      </div>

      <div className="divide-y divide-border-subtle">
        {taskList.map((task, index) => (
          <TaskItem key={`task-${index}`} task={task} />
        ))}
      </div>
    </div>
  );
}

export interface TaskTrackingObservationContentProps {
  event: ObservationEvent<TaskTrackerObservation>;
}

export function TaskTrackingObservationContent({
  event,
}: TaskTrackingObservationContentProps): React.ReactNode {
  const { observation } = event;
  const { command, task_list: taskList } = observation;
  const shouldShowTaskList = command === "plan" && taskList.length > 0;

  if (!shouldShowTaskList) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="task-tracking-list">
      <TaskListSection taskList={taskList} />
    </div>
  );
}
