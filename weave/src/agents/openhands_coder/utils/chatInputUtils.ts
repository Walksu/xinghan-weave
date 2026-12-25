const CLIPBOARD_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
};

/**
 * Screenshots and copied images are often exposed only via
 * `clipboardData.items` (not `clipboardData.files`). Normalize unnamed
 * clipboard files so validation and loading UI have stable labels.
 */
export function normalizePastedFile(file: File): File {
  if (file.name.trim()) {
    return file;
  }

  const extension =
    CLIPBOARD_IMAGE_EXTENSIONS[file.type] ??
    (file.type.startsWith("image/") ? "png" : "bin");

  return new File([file], `pasted-image-${Date.now()}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  });
}

export function partitionImagesForUpload(
  images: File[],
  markedUploadAsFileNames: readonly string[],
): { imagesToEmbed: File[]; imagesAsFiles: File[] } {
  const marked = new Set(markedUploadAsFileNames);
  const imagesToEmbed: File[] = [];
  const imagesAsFiles: File[] = [];

  for (const image of images) {
    if (marked.has(image.name)) {
      imagesAsFiles.push(image);
    } else {
      imagesToEmbed.push(image);
    }
  }

  return { imagesToEmbed, imagesAsFiles };
}

/**
 * Collect files from a paste event, including clipboard image items.
 */
export function getClipboardFiles(clipboardData: DataTransfer): File[] {
  const fromFileList = Array.from(clipboardData.files);
  if (fromFileList.length > 0) {
    return fromFileList.map(normalizePastedFile);
  }

  const fromItems: File[] = [];
  for (let i = 0; i < clipboardData.items.length; i += 1) {
    const item = clipboardData.items[i];
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      fromItems.push(normalizePastedFile(file));
    }
  }

  return fromItems;
}

export const isContentEmpty = (element: HTMLElement | null): boolean => {
  if (!element) {
    return true;
  }
  const text = element.innerText || element.textContent || "";
  return text.trim() === "";
};

export const clearEmptyContent = (element: HTMLElement | null): void => {
  if (element && isContentEmpty(element)) {
    element.innerHTML = "";
    element.textContent = "";
  }
};

export const getTextContent = (element: HTMLElement | null): string =>
  element?.innerText ?? element?.textContent ?? "";

export const clearTextContent = (element: HTMLElement | null): void => {
  if (element) {
    element.textContent = "";
  }
};

export const clearFileInput = (element: HTMLInputElement | null): void => {
  if (element) {
    element.value = "";
  }
};

export const ensureCursorVisible = (element: HTMLElement | null): void => {
  if (!element || typeof window === "undefined") {
    return;
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return;
  }

  const range = selection.getRangeAt(0);
  if (!range.getBoundingClientRect || !element.getBoundingClientRect) {
    return;
  }

  const rect = range.getBoundingClientRect();
  const inputRect = element.getBoundingClientRect();

  if (rect.bottom > inputRect.bottom) {
    element.scrollTop = element.scrollHeight - element.clientHeight;
  }
};

export const focusContentEditableAtEnd = (
  element: HTMLElement | null,
): void => {
  if (!element || typeof window === "undefined") {
    return;
  }

  element.focus();

  const selection = window.getSelection();
  if (!selection) {
    return;
  }

  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  ensureCursorVisible(element);
};

export const insertTextAtCaret = (
  element: HTMLElement | null,
  text: string,
): void => {
  if (!element || typeof window === "undefined") {
    return;
  }

  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  if (selection.rangeCount === 0 || !element.contains(selection.anchorNode)) {
    focusContentEditableAtEnd(element);
  } else {
    element.focus();
  }

  const caret = selection.getRangeAt(0);
  const context = document.createRange();
  context.selectNodeContents(element);
  context.setEnd(caret.startContainer, caret.startOffset);
  const lead = /\S$/.test(context.toString()) ? " " : "";
  context.selectNodeContents(element);
  context.setStart(caret.endContainer, caret.endOffset);
  const trail = /^\S/.test(context.toString()) ? " " : "";

  document.execCommand("insertText", false, `${lead}${text}${trail}`);
};

/**
 * Check if the selection caret is on the first visual/logical line of a contentEditable element.
 */
export const isCursorAtFirstLine = (element: HTMLElement | null): boolean => {
  if (!element || typeof window === "undefined") {
    return true;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return true;
  }
  const range = selection.getRangeAt(0);
  if (!element.contains(range.startContainer)) {
    return false;
  }

  const preRange = document.createRange();
  preRange.selectNodeContents(element);
  preRange.setEnd(range.startContainer, range.startOffset);
  const beforeText = preRange.toString();
  if (beforeText.includes("\n")) {
    return false;
  }

  if (range.getBoundingClientRect && element.getBoundingClientRect) {
    const caretRect = range.getBoundingClientRect();
    const elRect = element.getBoundingClientRect();
    if (caretRect.height > 0 && elRect.height > 0) {
      const style = window.getComputedStyle(element);
      const paddingTop = Number.parseFloat(style.paddingTop) || 0;
      const lineHeight = Number.parseFloat(style.lineHeight) || caretRect.height || 20;
      return caretRect.top - (elRect.top + paddingTop) < lineHeight * 0.9;
    }
  }

  return true;
};

/**
 * Check if the selection caret is on the last visual/logical line of a contentEditable element.
 */
export const isCursorAtLastLine = (element: HTMLElement | null): boolean => {
  if (!element || typeof window === "undefined") {
    return true;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return true;
  }
  const range = selection.getRangeAt(0);
  if (!element.contains(range.endContainer)) {
    return false;
  }

  const postRange = document.createRange();
  postRange.selectNodeContents(element);
  postRange.setStart(range.endContainer, range.endOffset);
  const afterText = postRange.toString();
  if (afterText.includes("\n")) {
    return false;
  }

  if (range.getBoundingClientRect && element.getBoundingClientRect) {
    const caretRect = range.getBoundingClientRect();
    const elRect = element.getBoundingClientRect();
    if (caretRect.height > 0 && elRect.height > 0) {
      const style = window.getComputedStyle(element);
      const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
      const lineHeight = Number.parseFloat(style.lineHeight) || caretRect.height || 20;
      return elRect.bottom - paddingBottom - caretRect.bottom < lineHeight * 0.9;
    }
  }

  return true;
};

export const isMobileUserAgent = (): boolean =>
  typeof navigator !== "undefined" &&
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );
