import { create } from "zustand";

export interface TaskComposerState {
  draft: string;
  images: File[];
  files: File[];
  imagesMarkedUploadAsFile: string[];
  pastedImageNames: string[];
  loadingFiles: string[];
  loadingImages: string[];
}

export const EMPTY_TASK_COMPOSER_STATE: TaskComposerState = Object.freeze({
  draft: "",
  images: [],
  files: [],
  imagesMarkedUploadAsFile: [],
  pastedImageNames: [],
  loadingFiles: [],
  loadingImages: [],
}) as TaskComposerState;

interface CoderComposerStoreState {
  drafts: Record<string, string>;
  images: Record<string, File[]>;
  files: Record<string, File[]>;
  imagesMarkedUploadAsFile: Record<string, string[]>;
  pastedImageNames: Record<string, string[]>;
  loadingFiles: Record<string, string[]>;
  loadingImages: Record<string, string[]>;

  setDraft: (taskId: string, draft: string) => void;
  clearDraft: (taskId: string) => void;
  addImages: (taskId: string, images: File[]) => void;
  addFiles: (taskId: string, files: File[]) => void;
  toggleImageUploadAsFile: (taskId: string, fileName: string) => void;
  markImagesAsPasted: (taskId: string, fileNames: string[]) => void;
  removeImage: (taskId: string, index: number) => void;
  removeFile: (taskId: string, index: number) => void;
  clearImages: (taskId: string) => void;
  clearFiles: (taskId: string) => void;
  clearAllFiles: (taskId: string) => void;
  addFileLoading: (taskId: string, fileName: string) => void;
  removeFileLoading: (taskId: string, fileName: string) => void;
  addImageLoading: (taskId: string, imageName: string) => void;
  removeImageLoading: (taskId: string, imageName: string) => void;
  clearAllLoading: (taskId: string) => void;
  resetTaskComposer: (taskId: string) => void;
}

export const useCoderComposerStore = create<CoderComposerStoreState>((set) => ({
  drafts: {},
  images: {},
  files: {},
  imagesMarkedUploadAsFile: {},
  pastedImageNames: {},
  loadingFiles: {},
  loadingImages: {},

  setDraft: (taskId, draft) =>
    set((state) => {
      if ((state.drafts[taskId] ?? "") === draft) return state;
      return {
        drafts: { ...state.drafts, [taskId]: draft },
      };
    }),

  clearDraft: (taskId) =>
    set((state) => {
      if (!(taskId in state.drafts)) return state;
      const next = { ...state.drafts };
      delete next[taskId];
      return { drafts: next };
    }),

  addImages: (taskId, images) =>
    set((state) => ({
      images: {
        ...state.images,
        [taskId]: [...(state.images[taskId] ?? []), ...images],
      },
    })),

  addFiles: (taskId, files) =>
    set((state) => ({
      files: {
        ...state.files,
        [taskId]: [...(state.files[taskId] ?? []), ...files],
      },
    })),

  toggleImageUploadAsFile: (taskId, fileName) =>
    set((state) => {
      const current = state.imagesMarkedUploadAsFile[taskId] ?? [];
      const marked = new Set(current);
      if (marked.has(fileName)) {
        marked.delete(fileName);
      } else {
        marked.add(fileName);
      }
      return {
        imagesMarkedUploadAsFile: {
          ...state.imagesMarkedUploadAsFile,
          [taskId]: [...marked],
        },
      };
    }),

  markImagesAsPasted: (taskId, fileNames) =>
    set((state) => {
      const current = state.pastedImageNames[taskId] ?? [];
      const merged = new Set([...current, ...fileNames]);
      return {
        pastedImageNames: {
          ...state.pastedImageNames,
          [taskId]: [...merged],
        },
      };
    }),

  removeImage: (taskId, index) =>
    set((state) => {
      const currentImages = state.images[taskId] ?? [];
      const removed = currentImages[index];
      const nextImages = [...currentImages];
      nextImages.splice(index, 1);

      const currentMarked = state.imagesMarkedUploadAsFile[taskId] ?? [];
      const currentPasted = state.pastedImageNames[taskId] ?? [];

      return {
        images: { ...state.images, [taskId]: nextImages },
        imagesMarkedUploadAsFile: {
          ...state.imagesMarkedUploadAsFile,
          [taskId]: removed
            ? currentMarked.filter((name) => name !== removed.name)
            : currentMarked,
        },
        pastedImageNames: {
          ...state.pastedImageNames,
          [taskId]: removed
            ? currentPasted.filter((name) => name !== removed.name)
            : currentPasted,
        },
      };
    }),

  removeFile: (taskId, index) =>
    set((state) => {
      const currentFiles = state.files[taskId] ?? [];
      const nextFiles = [...currentFiles];
      nextFiles.splice(index, 1);
      return {
        files: { ...state.files, [taskId]: nextFiles },
      };
    }),

  clearImages: (taskId) =>
    set((state) => ({
      images: { ...state.images, [taskId]: [] },
    })),

  clearFiles: (taskId) =>
    set((state) => ({
      files: { ...state.files, [taskId]: [] },
    })),

  clearAllFiles: (taskId) =>
    set((state) => ({
      images: { ...state.images, [taskId]: [] },
      files: { ...state.files, [taskId]: [] },
      imagesMarkedUploadAsFile: {
        ...state.imagesMarkedUploadAsFile,
        [taskId]: [],
      },
      pastedImageNames: { ...state.pastedImageNames, [taskId]: [] },
      loadingFiles: { ...state.loadingFiles, [taskId]: [] },
      loadingImages: { ...state.loadingImages, [taskId]: [] },
    })),

  addFileLoading: (taskId, fileName) =>
    set((state) => {
      const current = state.loadingFiles[taskId] ?? [];
      if (current.includes(fileName)) return state;
      return {
        loadingFiles: {
          ...state.loadingFiles,
          [taskId]: [...current, fileName],
        },
      };
    }),

  removeFileLoading: (taskId, fileName) =>
    set((state) => {
      const current = state.loadingFiles[taskId] ?? [];
      return {
        loadingFiles: {
          ...state.loadingFiles,
          [taskId]: current.filter((name) => name !== fileName),
        },
      };
    }),

  addImageLoading: (taskId, imageName) =>
    set((state) => {
      const current = state.loadingImages[taskId] ?? [];
      if (current.includes(imageName)) return state;
      return {
        loadingImages: {
          ...state.loadingImages,
          [taskId]: [...current, imageName],
        },
      };
    }),

  removeImageLoading: (taskId, imageName) =>
    set((state) => {
      const current = state.loadingImages[taskId] ?? [];
      return {
        loadingImages: {
          ...state.loadingImages,
          [taskId]: current.filter((name) => name !== imageName),
        },
      };
    }),

  clearAllLoading: (taskId) =>
    set((state) => ({
      loadingFiles: { ...state.loadingFiles, [taskId]: [] },
      loadingImages: { ...state.loadingImages, [taskId]: [] },
    })),

  resetTaskComposer: (taskId) =>
    set((state) => {
      const drafts = { ...state.drafts };
      const images = { ...state.images };
      const files = { ...state.files };
      const imagesMarkedUploadAsFile = { ...state.imagesMarkedUploadAsFile };
      const pastedImageNames = { ...state.pastedImageNames };
      const loadingFiles = { ...state.loadingFiles };
      const loadingImages = { ...state.loadingImages };

      delete drafts[taskId];
      delete images[taskId];
      delete files[taskId];
      delete imagesMarkedUploadAsFile[taskId];
      delete pastedImageNames[taskId];
      delete loadingFiles[taskId];
      delete loadingImages[taskId];

      return {
        drafts,
        images,
        files,
        imagesMarkedUploadAsFile,
        pastedImageNames,
        loadingFiles,
        loadingImages,
      };
    }),
}));
