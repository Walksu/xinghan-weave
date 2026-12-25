import { useEffect, useState } from "react";
import { FileText, Image as ImageIcon, Loader2, X } from "lucide-react";
import { useI18n } from "../../../services/i18n";
import { useCoderComposerStore } from "../stores/useCoderComposerStore";
import { isMobileUserAgent } from "../utils/chatInputUtils";
import { cn } from "../utils/cn";
import { formatFileSize, getFileExtension } from "../utils/fileValidation";

const EMPTY_FILES: File[] = [];
const EMPTY_STRINGS: string[] = [];

export interface UploadedFilesProps {
  taskId: string;
  disabled?: boolean;
  showUploadAsFileToggle?: boolean;
  className?: string;
}

interface UploadedFileChipProps {
  file: File;
  onRemove: () => void;
  isLoading?: boolean;
  disabled?: boolean;
}

function UploadedFileChip({
  file,
  onRemove,
  isLoading = false,
  disabled = false,
}: UploadedFileChipProps) {
  const { t } = useI18n();
  const isMobile = isMobileUserAgent();
  const ext = getFileExtension(file.name);
  const sizeLabel = !isLoading && file.size > 0 ? formatFileSize(file.size) : "";
  const removeLabel = t(`移除文件 ${file.name}`, `Remove file ${file.name}`);

  return (
    <div
      data-testid="uploaded-file-chip"
      className={cn(
        "group relative flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] max-w-[200px] px-2.5 py-1.5 transition-colors shrink-0",
        isLoading && "opacity-80",
      )}
    >
      {!isLoading && !disabled && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          title={removeLabel}
          className={cn(
            "z-10 flex w-4 h-4 rounded-full items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] cursor-pointer absolute -top-1.5 -right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shadow-xs",
            isMobile && "opacity-100",
          )}
        >
          <X className="w-2.5 h-2.5" strokeWidth={2.5} aria-hidden />
        </button>
      )}

      <div className="flex flex-col justify-center min-w-0 flex-1">
        <span
          title={file.name}
          className={cn(
            "text-[12px] font-medium leading-4 truncate",
            isLoading
              ? "text-[var(--ink-muted)]"
              : "text-[var(--ink-primary)]",
          )}
        >
          {file.name}
        </span>
        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] leading-3.5 text-[var(--ink-muted)]">
          <FileText className="w-3 h-3 shrink-0" aria-hidden />
          <span className="font-mono-code">{ext}</span>
          {sizeLabel && (
            <>
              <span aria-hidden>·</span>
              <span className="tabular-nums">{sizeLabel}</span>
            </>
          )}
        </div>
      </div>

      {isLoading && (
        <div
          className="flex items-center justify-center shrink-0"
          aria-label={t("正在读取文件", "Reading file")}
        >
          <Loader2 className="animate-spin w-4 h-4 text-[var(--ink-secondary)]" />
        </div>
      )}
    </div>
  );
}

interface UploadedImageThumbProps {
  image: File;
  onRemove: () => void;
  isLoading?: boolean;
  disabled?: boolean;
  showUploadAsFileToggle?: boolean;
  uploadAsFileActive?: boolean;
  onToggleUploadAsFile?: () => void;
}

function UploadedImageThumb({
  image,
  onRemove,
  isLoading = false,
  disabled = false,
  showUploadAsFileToggle = true,
  uploadAsFileActive = false,
  onToggleUploadAsFile,
}: UploadedImageThumbProps) {
  const { t } = useI18n();
  const isMobile = isMobileUserAgent();
  const [imageUrl, setImageUrl] = useState<string>("");

  useEffect(() => {
    if (isLoading || image.size === 0 || typeof URL.createObjectURL !== "function") {
      setImageUrl("");
      return;
    }
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [image, isLoading]);

  const removeLabel = t(`移除图片 ${image.name}`, `Remove image ${image.name}`);
  const toggleLabel = uploadAsFileActive
    ? t(
        "已标记为普通文件（点击恢复为视觉图片嵌入）",
        "Marked as file (click to embed as image)",
      )
    : t(
        "切换为普通文件发送（不嵌入视觉图片）",
        "Upload as file instead of embedded image",
      );

  return (
    <div
      data-testid="uploaded-image-thumb"
      title={image.name}
      className={cn(
        "group relative flex h-13 w-13 min-h-13 min-w-13 items-center justify-center rounded-lg border bg-[var(--bg-subtle)] shrink-0 transition-colors",
        uploadAsFileActive
          ? "border-[var(--oh-accent)] ring-1 ring-[var(--oh-accent)]"
          : "border-[var(--border-hairline)]",
      )}
    >
      {isLoading ? (
        <Loader2
          className="animate-spin w-4 h-4 text-[var(--ink-secondary)]"
          aria-label={t("正在读取图片", "Reading image")}
        />
      ) : imageUrl ? (
        <img
          src={imageUrl}
          alt={image.name}
          className={cn(
            "h-full w-full rounded-[7px] object-cover",
            uploadAsFileActive && "opacity-65",
          )}
        />
      ) : (
        <ImageIcon
          className="w-5 h-5 text-[var(--ink-muted)]"
          aria-hidden
        />
      )}

      {!isLoading && !disabled && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          title={removeLabel}
          className={cn(
            "z-10 flex w-4 h-4 rounded-full items-center justify-center bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] cursor-pointer absolute -top-1.5 -right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shadow-xs",
            isMobile && "opacity-100",
          )}
        >
          <X className="w-2.5 h-2.5" strokeWidth={2.5} aria-hidden />
        </button>
      )}

      {showUploadAsFileToggle && onToggleUploadAsFile && !isLoading && (
        <button
          type="button"
          disabled={disabled}
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-pressed={uploadAsFileActive}
          data-testid="toggle-upload-as-file"
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) onToggleUploadAsFile();
          }}
          className={cn(
            "absolute bottom-1 left-1 z-10 flex h-4 w-4 items-center justify-center rounded-[5px] border transition-colors cursor-pointer shadow-xs",
            uploadAsFileActive
              ? "bg-[var(--oh-accent)] text-[var(--oh-accent-foreground)] border-[var(--oh-accent)]"
              : "bg-[var(--bg-elevated)]/90 text-[var(--ink-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]",
            disabled && "opacity-50 cursor-not-allowed",
          )}
        >
          {uploadAsFileActive ? (
            <FileText className="w-2.5 h-2.5" strokeWidth={2.25} aria-hidden />
          ) : (
            <ImageIcon className="w-2.5 h-2.5" strokeWidth={2.25} aria-hidden />
          )}
        </button>
      )}
    </div>
  );
}

export function UploadedFiles({
  taskId,
  disabled = false,
  showUploadAsFileToggle = true,
  className,
}: UploadedFilesProps) {
  const images = useCoderComposerStore(
    (state) => state.images[taskId] ?? EMPTY_FILES,
  );
  const files = useCoderComposerStore(
    (state) => state.files[taskId] ?? EMPTY_FILES,
  );
  const loadingFiles = useCoderComposerStore(
    (state) => state.loadingFiles[taskId] ?? EMPTY_STRINGS,
  );
  const loadingImages = useCoderComposerStore(
    (state) => state.loadingImages[taskId] ?? EMPTY_STRINGS,
  );
  const imagesMarkedUploadAsFile = useCoderComposerStore(
    (state) => state.imagesMarkedUploadAsFile[taskId] ?? EMPTY_STRINGS,
  );

  const removeFile = useCoderComposerStore((state) => state.removeFile);
  const removeImage = useCoderComposerStore((state) => state.removeImage);
  const toggleImageUploadAsFile = useCoderComposerStore(
    (state) => state.toggleImageUploadAsFile,
  );

  const pendingLoadingFiles = loadingFiles.filter(
    (name) => !files.some((f) => f.name === name),
  );
  const pendingLoadingImages = loadingImages.filter(
    (name) => !images.some((img) => img.name === name),
  );

  if (
    images.length === 0 &&
    files.length === 0 &&
    pendingLoadingFiles.length === 0 &&
    pendingLoadingImages.length === 0
  ) {
    return null;
  }

  return (
    <div
      data-testid="uploaded-files-strip"
      className={cn("flex w-full flex-col gap-2 pb-2.5", className)}
    >
      <div className="flex w-full items-center gap-2.5 overflow-x-auto custom-scrollbar pt-2 pb-0.5 px-0.5">
        {files.map((file, index) => (
          <UploadedFileChip
            key={`file-${index}-${file.name}`}
            file={file}
            onRemove={() => removeFile(taskId, index)}
            isLoading={loadingFiles.includes(file.name)}
            disabled={disabled}
          />
        ))}

        {pendingLoadingFiles.map((fileName, index) => (
          <UploadedFileChip
            key={`loading-file-${index}-${fileName}`}
            file={new File([], fileName)}
            onRemove={() => {}}
            isLoading
            disabled
          />
        ))}

        {images.map((image, index) => (
          <UploadedImageThumb
            key={`image-${index}-${image.name}`}
            image={image}
            onRemove={() => removeImage(taskId, index)}
            isLoading={loadingImages.includes(image.name)}
            disabled={disabled}
            showUploadAsFileToggle={showUploadAsFileToggle}
            uploadAsFileActive={imagesMarkedUploadAsFile.includes(image.name)}
            onToggleUploadAsFile={() =>
              toggleImageUploadAsFile(taskId, image.name)
            }
          />
        ))}

        {pendingLoadingImages.map((imageName, index) => (
          <UploadedImageThumb
            key={`loading-image-${index}-${imageName}`}
            image={new File([], imageName)}
            onRemove={() => {}}
            isLoading
            disabled
            showUploadAsFileToggle={false}
          />
        ))}
      </div>
    </div>
  );
}
