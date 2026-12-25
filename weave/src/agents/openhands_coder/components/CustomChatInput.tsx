import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Cpu,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { useI18n } from "../../../services/i18n";
import { useCoderComposerStore } from "../stores/useCoderComposerStore";
import {
  clearEmptyContent,
  clearFileInput,
  clearTextContent,
  ensureCursorVisible,
  focusContentEditableAtEnd,
  getClipboardFiles,
  getTextContent,
  isContentEmpty,
  isCursorAtFirstLine,
  isCursorAtLastLine,
  isMobileUserAgent,
} from "../utils/chatInputUtils";
import { cn } from "../utils/cn";
import { UploadedFiles } from "./UploadedFiles";

const EMPTY_FILES: File[] = [];
const EMPTY_STRINGS: string[] = [];

export interface FileSelectionOptions {
  fromPaste?: boolean;
  fromDrop?: boolean;
}

export interface CustomChatInputProps {
  taskId: string;
  effectiveModel: string;
  disabled?: boolean;
  isSubmitting?: boolean;
  placeholder?: string;
  executionState?: string | null;
  showKernelControls?: boolean;
  sentHistory?: string[];
  onSubmit: (text: string) => void;
  onFilesSelected?: (files: File[], options?: FileSelectionOptions) => void;
  onPauseTask?: () => void;
  onResumeTask?: () => void;
  onInterruptTask?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  className?: string;
  buttonClassName?: string;
}

export function DragOverOverlay() {
  const { t } = useI18n();
  return (
    <div data-testid="chat-drag-over" className="drag-over pointer-events-none">
      <div className="drag-over-content-wrapper">
        <div className="flex items-center justify-center w-9 h-9 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)]">
          <ImageIcon className="w-5 h-5" aria-hidden />
        </div>
        <p className="drag-over-ui-content m-0">
          {t("松开以上传文件或图片", "Drop your files or images here")}
        </p>
      </div>
    </div>
  );
}

function truncateModelLabel(model: string, maxChars = 24): string {
  if (model.length <= maxChars) return model;
  return `${model.slice(0, maxChars)}…`;
}

export function CustomChatInput({
  taskId,
  effectiveModel,
  disabled = false,
  isSubmitting = false,
  placeholder,
  executionState,
  showKernelControls = false,
  sentHistory = EMPTY_STRINGS,
  onSubmit,
  onFilesSelected,
  onPauseTask,
  onResumeTask,
  onInterruptTask,
  onFocus,
  onBlur,
  className,
  buttonClassName,
}: CustomChatInputProps) {
  const { t } = useI18n();
  const chatInputRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);
  const historyIndexRef = useRef<number>(-1);
  const unsentDraftRef = useRef<string>("");
  const prevTaskIdRef = useRef<string>(taskId);
  const lastInternalDraftRef = useRef<{ taskId: string; value: string } | null>(
    null,
  );

  const [isDragOver, setIsDragOver] = useState(false);

  const draft = useCoderComposerStore((s) => s.drafts[taskId] ?? "");
  const images = useCoderComposerStore((s) => s.images[taskId] ?? EMPTY_FILES);
  const files = useCoderComposerStore((s) => s.files[taskId] ?? EMPTY_FILES);
  const loadingFiles = useCoderComposerStore(
    (s) => s.loadingFiles[taskId] ?? EMPTY_STRINGS,
  );
  const loadingImages = useCoderComposerStore(
    (s) => s.loadingImages[taskId] ?? EMPTY_STRINGS,
  );
  const setDraft = useCoderComposerStore((s) => s.setDraft);

  const [hasText, setHasText] = useState(() => draft.trim().length > 0);
  const hasAttachments = images.length > 0 || files.length > 0;
  const isLoadingAttachments =
    loadingFiles.length > 0 || loadingImages.length > 0;
  const canSubmit =
    !disabled &&
    !isSubmitting &&
    !isLoadingAttachments &&
    (hasText || hasAttachments);

  const inputPlaceholder =
    placeholder ??
    t(
      "输入编码指令、补充要求，或拖放/粘贴文件与截图...",
      "Type coding instructions, follow-ups, or drop/paste files & screenshots...",
    );

  // Restore persisted draft when taskId changes or when store draft is cleared externally
  useEffect(() => {
    const el = chatInputRef.current;
    if (el) {
      const currentDomText = getTextContent(el);
      if (currentDomText !== draft) {
        if (draft.length === 0) {
          clearTextContent(el);
          clearEmptyContent(el);
        } else {
          el.textContent = draft;
        }
      }
    }
    setHasText(draft.trim().length > 0);

    const taskChanged = prevTaskIdRef.current !== taskId;
    prevTaskIdRef.current = taskId;

    const matchedInternalHistory =
      !taskChanged &&
      lastInternalDraftRef.current !== null &&
      lastInternalDraftRef.current.taskId === taskId &&
      lastInternalDraftRef.current.value === draft;
    lastInternalDraftRef.current = null;

    if (!matchedInternalHistory) {
      historyIndexRef.current = -1;
      unsentDraftRef.current = "";
    }
  }, [taskId, draft]);

  // Reset history navigation when task changes and optionally focus on mount
  useEffect(() => {
    if (!disabled && chatInputRef.current) {
      focusContentEditableAtEnd(chatInputRef.current);
    }
    // Mount focus only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  const syncDomDraft = useCallback(() => {
    const el = chatInputRef.current;
    if (!el) return;
    clearEmptyContent(el);
    const nextText = getTextContent(el);
    setHasText(nextText.trim().length > 0);
    setDraft(taskId, nextText);
    ensureCursorVisible(el);
  }, [setDraft, taskId]);

  const triggerSubmit = useCallback(() => {
    if (disabled || isSubmitting || isLoadingAttachments) return;
    const el = chatInputRef.current;
    const currentText = getTextContent(el);
    const trimmed = currentText.trim();
    const state = useCoderComposerStore.getState();
    const hasAttached =
      (state.images[taskId]?.length ?? 0) > 0 ||
      (state.files[taskId]?.length ?? 0) > 0;

    if (!trimmed && !hasAttached) {
      return;
    }

    historyIndexRef.current = -1;
    unsentDraftRef.current = "";
    onSubmit(currentText);
    clearFileInput(fileInputRef.current);
  }, [disabled, isLoadingAttachments, isSubmitting, onSubmit, taskId]);

  const handleInput = useCallback(() => {
    historyIndexRef.current = -1;
    syncDomDraft();
  }, [syncDomDraft]);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      const clipboardFiles = getClipboardFiles(e.clipboardData);
      if (clipboardFiles.length > 0) {
        e.preventDefault();
        onFilesSelected?.(clipboardFiles, { fromPaste: true });
        return;
      }

      const plainText = e.clipboardData.getData("text/plain");
      if (plainText) {
        e.preventDefault();
        document.execCommand("insertText", false, plainText);
        window.setTimeout(() => {
          syncDomDraft();
        }, 0);
      }
    },
    [disabled, onFilesSelected, syncDomDraft],
  );

  const applyHistoryText = useCallback(
    (value: string) => {
      const el = chatInputRef.current;
      if (!el) return;
      if (value.length === 0) {
        clearTextContent(el);
        clearEmptyContent(el);
      } else {
        el.textContent = value;
      }
      setHasText(value.trim().length > 0);
      lastInternalDraftRef.current = { taskId, value };
      setDraft(taskId, value);
      focusContentEditableAtEnd(el);
    },
    [setDraft, taskId],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const composing =
        isComposingRef.current ||
        e.nativeEvent.isComposing ||
        e.keyCode === 229;
      if (composing) {
        return;
      }

      const el = chatInputRef.current;

      if (e.key === "ArrowUp" && sentHistory.length > 0 && el) {
        if (
          isCursorAtFirstLine(el) &&
          (historyIndexRef.current >= 0 || isContentEmpty(el))
        ) {
          e.preventDefault();
          if (historyIndexRef.current === -1) {
            unsentDraftRef.current = getTextContent(el);
            historyIndexRef.current = sentHistory.length - 1;
          } else if (historyIndexRef.current > 0) {
            historyIndexRef.current -= 1;
          }
          applyHistoryText(sentHistory[historyIndexRef.current] ?? "");
          return;
        }
      }

      if (e.key === "ArrowDown" && historyIndexRef.current >= 0 && el) {
        if (isCursorAtLastLine(el)) {
          e.preventDefault();
          if (historyIndexRef.current < sentHistory.length - 1) {
            historyIndexRef.current += 1;
            applyHistoryText(sentHistory[historyIndexRef.current] ?? "");
          } else {
            historyIndexRef.current = -1;
            applyHistoryText(unsentDraftRef.current);
          }
          return;
        }
      }

      if (e.key !== "Enter") {
        return;
      }

      const state = useCoderComposerStore.getState();
      const hasAttached =
        (state.images[taskId]?.length ?? 0) > 0 ||
        (state.files[taskId]?.length ?? 0) > 0;

      if (isContentEmpty(el) && !hasAttached) {
        e.preventDefault();
        clearEmptyContent(el);
        return;
      }

      if (!isMobileUserAgent() && !e.shiftKey && !disabled) {
        e.preventDefault();
        triggerSubmit();
      }
    },
    [applyHistoryText, disabled, sentHistory, taskId, triggerSubmit],
  );

  const handleFileIconClick = useCallback(() => {
    if (disabled || isSubmitting) return;
    fileInputRef.current?.click();
  }, [disabled, isSubmitting]);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = Array.from(e.target.files || []);
      if (selected.length > 0) {
        onFilesSelected?.(selected);
      }
      clearFileInput(e.target);
    },
    [onFilesSelected],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (disabled) return;
      e.preventDefault();
      if (!isDragOver) setIsDragOver(true);
    },
    [disabled, isDragOver],
  );

  const handleDragLeave = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (
        disabled ||
        chatContainerRef.current?.contains(e.relatedTarget as Node)
      ) {
        return;
      }
      e.preventDefault();
      setIsDragOver(false);
    },
    [disabled],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (disabled) return;
      e.preventDefault();
      setIsDragOver(false);
      const dropped = Array.from(e.dataTransfer.files || []);
      if (dropped.length > 0) {
        onFilesSelected?.(dropped, { fromDrop: true });
      }
    },
    [disabled, onFilesSelected],
  );

  const displayModel = effectiveModel || "auto";
  const modelPillLabel = truncateModelLabel(displayModel);
  const attachLabel = t("添加文件或图片", "Add files or images");
  const sendLabel = t("发送指令", "Send message");

  return (
    <div className={cn("w-full", className)}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="*/*"
        className="hidden"
        onChange={handleFileInputChange}
        data-testid="upload-image-input"
      />

      <div
        ref={chatContainerRef}
        data-testid="chat-input-container"
        className={cn(
          "relative w-full flex flex-col rounded-composer border border-[var(--oh-border-input)] bg-[var(--oh-surface)] focus-within:border-[var(--oh-focus)] transition-colors px-3.5 pt-3 pb-2.5",
          disabled && "opacity-75",
        )}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragOver && <DragOverOverlay />}

        <UploadedFiles taskId={taskId} disabled={disabled || isSubmitting} />

        {/* contentEditable composer input row */}
        <div className="w-full pb-2.5">
          <div
            ref={chatInputRef}
            className={cn(
              "chat-input bg-transparent text-[var(--ink-primary)] text-[14px] font-normal leading-5 outline-none resize-none custom-scrollbar min-h-6 max-h-64 overflow-y-auto block whitespace-pre-wrap",
              disabled && "cursor-not-allowed opacity-60",
            )}
            aria-disabled={disabled || undefined}
            aria-label={inputPlaceholder}
            aria-multiline="true"
            contentEditable={!disabled}
            data-placeholder={inputPlaceholder}
            data-testid="chat-input"
            role="textbox"
            tabIndex={disabled ? -1 : 0}
            onInput={handleInput}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              syncDomDraft();
            }}
            onFocus={onFocus}
            onBlur={() => {
              clearEmptyContent(chatInputRef.current);
              setHasText(!isContentEmpty(chatInputRef.current));
              onBlur?.();
            }}
          />
        </div>

        {/* Action row */}
        <div
          data-testid="chat-input-actions"
          className="w-full min-w-0 flex items-center justify-between gap-2 pt-2 border-t border-[var(--oh-border-subtle)]"
        >
          <div className="flex min-w-0 items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleFileIconClick}
              disabled={disabled || isSubmitting}
              aria-label={attachLabel}
              title={attachLabel}
              data-testid="add-files-button"
              className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Paperclip className="w-3.5 h-3.5" aria-hidden />
            </button>

            <span
              data-testid="chat-input-model-pill"
              title={t(
                `当前内核模型：${displayModel}`,
                `Active kernel model: ${displayModel}`,
              )}
              className="inline-flex items-center gap-1.5 rounded-pill border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-mono-code text-[var(--ink-secondary)] max-w-[220px]"
            >
              <Cpu className="w-3 h-3 shrink-0" aria-hidden />
              <span className="truncate">{modelPillLabel}</span>
            </span>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {showKernelControls && (
              <div
                data-testid="composer-kernel-controls"
                className="inline-flex items-center gap-1 rounded-pill border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 mr-1"
              >
                {executionState === "paused" ? (
                  onResumeTask && (
                    <button
                      type="button"
                      onClick={onResumeTask}
                      data-testid="composer-resume-button"
                      title={t("继续执行", "Resume")}
                      aria-label={t("继续执行", "Resume")}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-[11px] font-medium text-[var(--oh-success)] hover:bg-[var(--bg-main)] transition-colors"
                    >
                      <Play className="w-3 h-3" aria-hidden />
                      <span className="hidden sm:inline">
                        {t("继续", "Resume")}
                      </span>
                    </button>
                  )
                ) : (
                  onPauseTask && (
                    <button
                      type="button"
                      onClick={onPauseTask}
                      data-testid="composer-pause-button"
                      title={t("暂停执行", "Pause")}
                      aria-label={t("暂停执行", "Pause")}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-[11px] font-medium text-[var(--oh-warning)] hover:bg-[var(--bg-main)] transition-colors"
                    >
                      <Pause className="w-3 h-3" aria-hidden />
                      <span className="hidden sm:inline">
                        {t("暂停", "Pause")}
                      </span>
                    </button>
                  )
                )}
                {onInterruptTask && (
                  <button
                    type="button"
                    onClick={onInterruptTask}
                    data-testid="composer-stop-button"
                    title={t("终止执行", "Stop")}
                    aria-label={t("终止执行", "Stop")}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-[11px] font-medium text-[var(--oh-danger)] hover:bg-[var(--bg-main)] transition-colors"
                  >
                    <Square className="w-3 h-3" aria-hidden />
                    <span className="hidden sm:inline">
                      {t("终止", "Stop")}
                    </span>
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              data-testid="submit-button"
              onClick={triggerSubmit}
              disabled={!canSubmit}
              aria-busy={isSubmitting}
              aria-label={sendLabel}
              title={sendLabel}
              className={cn(
                "flex items-center justify-center rounded-full w-7 h-7 transition-all shrink-0",
                canSubmit
                  ? "codex-btn-primary cursor-pointer"
                  : "border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-muted)] opacity-55 cursor-not-allowed",
                buttonClassName,
              )}
            >
              {isSubmitting ? (
                <Loader2
                  data-testid="submit-button-pending-icon"
                  className="w-3.5 h-3.5 animate-spin"
                  aria-hidden
                />
              ) : (
                <ArrowUp className="w-3.5 h-3.5" aria-hidden />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
