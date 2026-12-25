import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import type { KernelStatus } from "../../../services/kernelClient";
import type {
  AgentAttachmentInput,
  AgentComposerMeta,
  Member,
  WeaveTask,
} from "../../../types/weave";
import { useCoderComposerStore } from "../stores/useCoderComposerStore";
import { cn } from "../utils/cn";
import {
  buildAttachmentPromptFallback,
  buildAttachmentsForSend,
  isFileImage,
  readFileAsAttachmentInput,
  validateAttachments,
} from "../utils/fileValidation";
import {
  CustomChatInput,
  type FileSelectionOptions,
} from "./CustomChatInput";

const EMPTY_FILES: File[] = [];
const EMPTY_STRINGS: string[] = [];

export interface InteractiveChatBoxProps {
  task: WeaveTask;
  activeLlmModel: string;
  kernelStatus: KernelStatus | null;
  currentUser?: Member;
  disabled?: boolean;
  placeholder?: string;
  onSubmit: (
    text: string,
    model: string,
    meta?: AgentComposerMeta,
  ) => void | Promise<void>;
  onPauseTask?: (taskId: string) => void;
  onResumeTask?: (taskId: string) => void;
  onInterruptTask?: (taskId: string) => void;
  onAttachmentError?: (message: string) => void;
  className?: string;
}

function ensureUniquePastedNames(
  files: File[],
  existingNames: Set<string>,
): File[] {
  let seq = 0;
  return files.map((file) => {
    if (!existingNames.has(file.name)) {
      existingNames.add(file.name);
      return file;
    }
    seq += 1;
    const dotIdx = file.name.lastIndexOf(".");
    const nextName =
      dotIdx > 0
        ? `${file.name.slice(0, dotIdx)}-${seq}${file.name.slice(dotIdx)}`
        : `${file.name}-${seq}`;
    existingNames.add(nextName);
    return new File([file], nextName, {
      type: file.type,
      lastModified: file.lastModified,
    });
  });
}

export function InteractiveChatBox({
  task,
  activeLlmModel,
  kernelStatus,
  currentUser,
  disabled = false,
  placeholder,
  onSubmit,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onAttachmentError,
  className,
}: InteractiveChatBoxProps) {
  const { t, lang } = useI18n();
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [historyByTask, setHistoryByTask] = useState<Record<string, string[]>>(
    {},
  );
  const submitGuardRef = useRef(false);

  const addImages = useCoderComposerStore((s) => s.addImages);
  const addFiles = useCoderComposerStore((s) => s.addFiles);
  const addFileLoading = useCoderComposerStore((s) => s.addFileLoading);
  const removeFileLoading = useCoderComposerStore((s) => s.removeFileLoading);
  const addImageLoading = useCoderComposerStore((s) => s.addImageLoading);
  const removeImageLoading = useCoderComposerStore((s) => s.removeImageLoading);
  const markImagesAsPasted = useCoderComposerStore((s) => s.markImagesAsPasted);
  const clearDraft = useCoderComposerStore((s) => s.clearDraft);
  const clearAllFiles = useCoderComposerStore((s) => s.clearAllFiles);

  useEffect(() => {
    setErrorBanner(null);
  }, [task.id]);

  const effectiveModel = kernelStatus?.llmModel || activeLlmModel || "auto";

  const showKernelControls =
    Boolean(kernelStatus?.kernelOnline) &&
    (Boolean(kernelStatus?.activeTaskIds.includes(task.id)) ||
      task.executionState === "running" ||
      task.executionState === "paused");

  const reportError = useCallback(
    (msg: string) => {
      setErrorBanner(msg);
      onAttachmentError?.(msg);
    },
    [onAttachmentError],
  );

  const handleFilesSelected = useCallback(
    async (rawSelectedFiles: File[], options?: FileSelectionOptions) => {
      if (disabled || rawSelectedFiles.length === 0) return;

      const state = useCoderComposerStore.getState();
      const existingFiles = state.files[task.id] ?? EMPTY_FILES;
      const existingImages = state.images[task.id] ?? EMPTY_FILES;

      const existingNames = new Set([
        ...existingFiles.map((f) => f.name),
        ...existingImages.map((img) => img.name),
      ]);
      const selectedFiles = options?.fromPaste
        ? ensureUniquePastedNames(rawSelectedFiles, existingNames)
        : rawSelectedFiles;

      const validation = validateAttachments(
        selectedFiles,
        existingFiles,
        existingImages,
        lang,
      );
      if (!validation.isValid) {
        reportError(
          validation.errorMessage ||
            t("附件校验失败", "Attachment validation failed"),
        );
        return;
      }

      setErrorBanner(null);

      const newImages = selectedFiles.filter((f) => isFileImage(f));
      const newNonImages = selectedFiles.filter((f) => !isFileImage(f));

      if (options?.fromPaste && newImages.length > 0) {
        markImagesAsPasted(
          task.id,
          newImages.map((img) => img.name),
        );
      }

      newNonImages.forEach((f) => addFileLoading(task.id, f.name));
      newImages.forEach((img) => addImageLoading(task.id, img.name));

      const validNonImages: File[] = [];
      const validImages: File[] = [];
      const errors: string[] = [];

      await Promise.all([
        ...newNonImages.map(async (file) => {
          try {
            await readFileAsAttachmentInput(file, { lang });
            validNonImages.push(file);
          } catch (err) {
            errors.push(
              err instanceof Error
                ? err.message
                : t(`读取文件失败：${file.name}`, `Failed to read ${file.name}`),
            );
          } finally {
            removeFileLoading(task.id, file.name);
          }
        }),
        ...newImages.map(async (img) => {
          try {
            await readFileAsAttachmentInput(img, { lang });
            validImages.push(img);
          } catch (err) {
            errors.push(
              err instanceof Error
                ? err.message
                : t(`读取图片失败：${img.name}`, `Failed to read ${img.name}`),
            );
          } finally {
            removeImageLoading(task.id, img.name);
          }
        }),
      ]);

      if (validNonImages.length > 0) {
        addFiles(task.id, validNonImages);
      }
      if (validImages.length > 0) {
        addImages(task.id, validImages);
      }
      if (errors.length > 0) {
        reportError(errors[0]);
      }
    },
    [
      addFileLoading,
      addFiles,
      addImageLoading,
      addImages,
      disabled,
      lang,
      markImagesAsPasted,
      removeFileLoading,
      removeImageLoading,
      reportError,
      t,
      task.id,
    ],
  );

  const handleSubmit = useCallback(
    async (rawText: string) => {
      if (disabled || submitGuardRef.current) return;

      const state = useCoderComposerStore.getState();
      const taskImages = state.images[task.id] ?? EMPTY_FILES;
      const taskFiles = state.files[task.id] ?? EMPTY_FILES;
      const markedAsFile =
        state.imagesMarkedUploadAsFile[task.id] ?? EMPTY_STRINGS;

      const trimmed = rawText.trim();
      const hasAttachments = taskImages.length > 0 || taskFiles.length > 0;
      if (!trimmed && !hasAttachments) {
        return;
      }

      submitGuardRef.current = true;
      setIsSubmitting(true);
      setErrorBanner(null);

      try {
        let attachments: AgentAttachmentInput[] | undefined;
        if (hasAttachments) {
          attachments = await buildAttachmentsForSend(
            taskImages,
            taskFiles,
            markedAsFile,
            lang,
          );
        }

        const attachmentCount = attachments?.length ?? 0;
        const submitText =
          trimmed.length > 0
            ? rawText
            : buildAttachmentPromptFallback(attachmentCount, lang);

        const meta: AgentComposerMeta | undefined =
          attachments && attachments.length > 0 ? { attachments } : undefined;

        const maybePromise = onSubmit(submitText, effectiveModel, meta);
        if (
          maybePromise &&
          typeof (maybePromise as Promise<void>).then === "function"
        ) {
          await maybePromise;
        }

        if (trimmed.length > 0) {
          setHistoryByTask((prev) => {
            const existing = prev[task.id] ?? EMPTY_STRINGS;
            const last = existing[existing.length - 1];
            if (last === rawText) return prev;
            return {
              ...prev,
              [task.id]: [...existing.slice(-29), rawText],
            };
          });
        }

        clearDraft(task.id);
        clearAllFiles(task.id);
      } catch (err) {
        reportError(
          err instanceof Error
            ? err.message
            : t("发送消息失败，请重试", "Failed to send message, please retry"),
        );
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      clearAllFiles,
      clearDraft,
      disabled,
      effectiveModel,
      lang,
      onSubmit,
      reportError,
      t,
      task.id,
    ],
  );

  const computedPlaceholder =
    placeholder ??
    (currentUser && currentUser.id === "__guest__"
      ? t(
          "请先登录万寰 / 星瀚账号，或输入补充要求...",
          "Sign in first, or type follow-up instructions...",
        )
      : currentUser
        ? t(
            `以「${currentUser.name} · ${currentUser.role}」身份输入编码指令、补充要求或拖放附件...`,
            `Send coding instructions or attach files as ${currentUser.name} · ${currentUser.role}...`,
          )
        : undefined);

  return (
    <div
      data-testid="interactive-chat-box"
      className={cn(
        "shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-main)] px-[clamp(16px,4vw,48px)] py-3",
        className,
      )}
    >
      <div className="w-full max-w-[920px] mx-auto space-y-2">
        {errorBanner && (
          <div
            role="alert"
            data-testid="composer-error-banner"
            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--oh-danger)]/30 bg-[var(--oh-danger-soft)] px-3 py-1.5 text-[12px] text-[var(--oh-danger-soft-foreground)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span className="truncate">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label={t("关闭错误提示", "Dismiss error")}
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden />
            </button>
          </div>
        )}

        <CustomChatInput
          taskId={task.id}
          effectiveModel={effectiveModel}
          disabled={disabled}
          isSubmitting={isSubmitting}
          placeholder={computedPlaceholder}
          executionState={task.executionState}
          showKernelControls={showKernelControls}
          sentHistory={historyByTask[task.id] ?? EMPTY_STRINGS}
          onSubmit={handleSubmit}
          onFilesSelected={handleFilesSelected}
          onPauseTask={onPauseTask ? () => onPauseTask(task.id) : undefined}
          onResumeTask={onResumeTask ? () => onResumeTask(task.id) : undefined}
          onInterruptTask={
            onInterruptTask ? () => onInterruptTask(task.id) : undefined
          }
        />
      </div>
    </div>
  );
}
