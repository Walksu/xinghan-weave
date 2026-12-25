import type { Language } from "../../../services/i18n";

export const MAX_ATTACHMENT_COUNT = 5;
export const MAX_IMAGE_COUNT = 4;
export const MAX_TEXT_FILE_BYTES = 512 * 1024; // 512 KB
export const MAX_TEXT_SNIPPET_CHARS = 16_000;
export const MAX_IMAGE_RAW_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE_DATA_URL_CHARS = Math.floor(2.8 * 1024 * 1024); // ~2.8 MB base64 encoded
export const MAX_BINARY_FILE_BYTES = 10 * 1024 * 1024; // 10 MB metadata-only cap

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
]);

const DATA_IMAGE_URL_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i;

const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "mdx",
  "markdown",
  "json",
  "jsonc",
  "jsonl",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "sass",
  "less",
  "svg",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "mts",
  "cts",
  "py",
  "pyi",
  "rs",
  "go",
  "java",
  "kt",
  "kts",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cc",
  "cxx",
  "cs",
  "rb",
  "php",
  "sh",
  "bash",
  "zsh",
  "fish",
  "ps1",
  "psm1",
  "bat",
  "cmd",
  "sql",
  "csv",
  "tsv",
  "log",
  "diff",
  "patch",
  "gitignore",
  "dockerignore",
  "editorconfig",
]);

const TEXT_FILENAMES = new Set([
  "dockerfile",
  "makefile",
  "readme",
  "license",
  "changelog",
  ".gitignore",
  ".env",
  ".env.example",
]);

export interface AttachmentPayload {
  name: string;
  type: string;
  size: number;
  isImage: boolean;
  uploadAsFile?: boolean;
  dataUrl?: string;
  textSnippet?: string;
}

export interface FileValidationResult {
  isValid: boolean;
  errorMessage?: string;
  oversizedFiles?: string[];
}

export function isMarkdownFilePath(path: string): boolean {
  const idx = path.lastIndexOf(".");
  if (idx === -1) return false;
  return MARKDOWN_EXTS.has(path.slice(idx + 1).toLowerCase());
}

export function isFileImage(
  file: Pick<File, "type" | "name"> | { type?: string; name?: string },
): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) {
    return ALLOWED_IMAGE_MIME_TYPES.has(mime) || mime === "image/bmp";
  }
  const ext = (file.name || "").split(".").pop()?.toLowerCase() ?? "";
  return ["png", "jpg", "jpeg", "gif", "webp"].includes(ext);
}

export function isTextLikeFile(file: { type?: string; name: string }): boolean {
  const mime = (file.type || "").toLowerCase();
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/javascript" ||
    mime === "application/typescript" ||
    mime === "application/x-yaml" ||
    mime === "application/yaml" ||
    mime === "image/svg+xml"
  ) {
    return true;
  }

  const baseName = file.name.split(/[/\\]/).pop()?.toLowerCase() ?? "";
  if (TEXT_FILENAMES.has(baseName)) {
    return true;
  }

  const ext = baseName.includes(".") ? baseName.split(".").pop() ?? "" : "";
  return TEXT_EXTENSIONS.has(ext);
}

export function getFileExtension(fileName: string): string {
  const extension = fileName.split(".").pop()?.toUpperCase();
  return extension || "FILE";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildAttachmentPromptFallback(
  count: number,
  lang: Language = "zh-CN",
): string {
  return lang === "en-US"
    ? `[Attached ${count} file(s)]`
    : `[附带 ${count} 个附件]`;
}

/**
 * Validate new attachment selections against SPEC.md §7.1 limits:
 * - Max 5 total attachments per send
 * - Max 4 images per send
 * - Images <= 2 MB raw
 * - Text/code files <= 512 KB
 */
export function validateAttachments(
  newFiles: File[],
  existingFiles: File[] = [],
  existingImages: File[] = [],
  lang: Language = "zh-CN",
): FileValidationResult {
  const isEn = lang === "en-US";
  const totalCount = existingFiles.length + existingImages.length + newFiles.length;
  if (totalCount > MAX_ATTACHMENT_COUNT) {
    return {
      isValid: false,
      errorMessage: isEn
        ? `Maximum ${MAX_ATTACHMENT_COUNT} attachments allowed per message.`
        : `单次最多支持附加 ${MAX_ATTACHMENT_COUNT} 个文件或图片。`,
    };
  }

  const newImages = newFiles.filter((f) => isFileImage(f));
  if (existingImages.length + newImages.length > MAX_IMAGE_COUNT) {
    return {
      isValid: false,
      errorMessage: isEn
        ? `Maximum ${MAX_IMAGE_COUNT} images allowed per message.`
        : `单次最多支持附加 ${MAX_IMAGE_COUNT} 张图片。`,
    };
  }

  const oversizedImages = newImages.filter((f) => f.size > MAX_IMAGE_RAW_BYTES);
  if (oversizedImages.length > 0) {
    const names = oversizedImages.map((f) => f.name);
    return {
      isValid: false,
      oversizedFiles: names,
      errorMessage: isEn
        ? `Images exceeding 2 MB are not allowed: ${names.join(", ")}`
        : `图片大小不能超过 2 MB：${names.join("、")}`,
    };
  }

  const nonImages = newFiles.filter((f) => !isFileImage(f));
  const oversizedText = nonImages.filter(
    (f) => isTextLikeFile(f) && f.size > MAX_TEXT_FILE_BYTES,
  );
  if (oversizedText.length > 0) {
    const names = oversizedText.map((f) => f.name);
    return {
      isValid: false,
      oversizedFiles: names,
      errorMessage: isEn
        ? `Text/code files exceeding 512 KB are not allowed: ${names.join(", ")}`
        : `文本/代码文件大小不能超过 512 KB：${names.join("、")}`,
    };
  }

  const oversizedBinary = nonImages.filter(
    (f) => !isTextLikeFile(f) && f.size > MAX_BINARY_FILE_BYTES,
  );
  if (oversizedBinary.length > 0) {
    const names = oversizedBinary.map((f) => f.name);
    return {
      isValid: false,
      oversizedFiles: names,
      errorMessage: isEn
        ? `Files exceeding 10 MB are not allowed: ${names.join(", ")}`
        : `文件大小不能超过 10 MB：${names.join("、")}`,
    };
  }

  return { isValid: true };
}

/**
 * Compatibility wrapper matching OpenHands-main signature.
 */
export function validateFiles(
  newFiles: File[],
  existingFiles: File[] = [],
  lang: Language = "zh-CN",
): FileValidationResult {
  const existingImages = existingFiles.filter((f) => isFileImage(f));
  const existingNonImages = existingFiles.filter((f) => !isFileImage(f));
  return validateAttachments(newFiles, existingNonImages, existingImages, lang);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Failed to read file as data URL"));
      reader.onabort = () => reject(new Error("Aborted reading file"));
      reader.readAsDataURL(blob);
    });
  }
  return blob.arrayBuffer().then((buf) => {
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    const mime = blob.type || "application/octet-stream";
    return `data:${mime};base64,${btoa(binary)}`;
  });
}

async function readFileAsUtf8Text(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error(`Failed to read text file: ${file.name}`));
      reader.readAsText(file, "utf-8");
    });
  }
  const buf = await file.arrayBuffer();
  return new TextDecoder("utf-8").decode(buf);
}

export async function readFileAsAttachmentInput(
  file: File,
  options?: { uploadAsFile?: boolean; lang?: Language },
): Promise<AttachmentPayload> {
  const isImage = isFileImage(file);
  const uploadAsFile = Boolean(options?.uploadAsFile);
  const lang = options?.lang ?? "zh-CN";
  const isEn = lang === "en-US";

  if (isImage) {
    if (file.size > MAX_IMAGE_RAW_BYTES) {
      throw new Error(
        isEn
          ? `Image "${file.name}" exceeds 2 MB limit.`
          : `图片“${file.name}”超过 2 MB 限制。`,
      );
    }
    const basePayload: AttachmentPayload = {
      name: file.name,
      type: file.type || "image/png",
      size: file.size,
      isImage: true,
      uploadAsFile,
    };
    if (uploadAsFile) {
      return basePayload;
    }
    const dataUrl = await readBlobAsDataUrl(file);
    if (!DATA_IMAGE_URL_RE.test(dataUrl)) {
      throw new Error(
        isEn
          ? `Unsupported image format for "${file.name}".`
          : `不支持的图片格式：“${file.name}”。`,
      );
    }
    if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
      throw new Error(
        isEn
          ? `Encoded image "${file.name}" exceeds 2.8 MB limit.`
          : `编码后的图片“${file.name}”超过 2.8 MB 限制。`,
      );
    }
    return {
      ...basePayload,
      dataUrl,
    };
  }

  if (isTextLikeFile(file) && file.size <= MAX_TEXT_FILE_BYTES) {
    const rawText = await readFileAsUtf8Text(file);
    const textSnippet =
      rawText.length > MAX_TEXT_SNIPPET_CHARS
        ? `${rawText.slice(0, MAX_TEXT_SNIPPET_CHARS)}\n... [truncated]`
        : rawText;
    return {
      name: file.name,
      type: file.type || "text/plain",
      size: file.size,
      isImage: false,
      textSnippet,
    };
  }

  return {
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size,
    isImage: false,
  };
}

export async function buildAttachmentsForSend(
  images: File[],
  files: File[],
  markedUploadAsFileNames: readonly string[] = [],
  lang: Language = "zh-CN",
): Promise<AttachmentPayload[]> {
  const marked = new Set(markedUploadAsFileNames);
  const validation = validateAttachments(files.concat(images), [], [], lang);
  if (!validation.isValid) {
    throw new Error(validation.errorMessage || "Invalid attachments");
  }

  const results: AttachmentPayload[] = [];
  for (const image of images) {
    results.push(
      await readFileAsAttachmentInput(image, {
        uploadAsFile: marked.has(image.name),
        lang,
      }),
    );
  }
  for (const file of files) {
    results.push(await readFileAsAttachmentInput(file, { lang }));
  }
  return results;
}
