import { create } from 'zustand';

export interface FileDraft {
  content: string;
  savedContent: string;
}

interface EditorState {
  drafts: Record<string, FileDraft>;
  initDraft: (file: string, content: string) => void;
  setDraft: (file: string, content: string) => void;
  setSaved: (file: string, content: string) => void;
  discardDraft: (file: string) => void;
  isDirty: (file: string) => boolean;
  getDraft: (file: string) => string | null;
  clearAllDrafts: () => void;
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  drafts: {},
  initDraft: (file, content) =>
    set((s) => {
      if (s.drafts[file]) return s;
      return { drafts: { ...s.drafts, [file]: { content, savedContent: content } } };
    }),
  setDraft: (file, content) =>
    set((s) => {
      const existing = s.drafts[file];
      const savedContent = existing ? existing.savedContent : content;
      return { drafts: { ...s.drafts, [file]: { content, savedContent } } };
    }),
  setSaved: (file, content) =>
    set((s) => ({
      drafts: { ...s.drafts, [file]: { content, savedContent: content } },
    })),
  discardDraft: (file) =>
    set((s) => {
      if (!s.drafts[file]) return s;
      const next = { ...s.drafts };
      delete next[file];
      return { drafts: next };
    }),
  isDirty: (file) => {
    const draft = get().drafts[file];
    return draft !== undefined && draft.content !== draft.savedContent;
  },
  getDraft: (file) => get().drafts[file]?.content ?? null,
  clearAllDrafts: () => set({ drafts: {} }),
}));
