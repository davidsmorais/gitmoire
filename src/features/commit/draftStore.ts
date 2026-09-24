import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface CommitDraftState {
  drafts: Record<string, string>;
  prefixSelections: Record<string, string[]>;
  amendFor: string | null;
  setDraft: (path: string, message: string) => void;
  clearDraft: (path: string) => void;
  setAmend: (path: string, amend: boolean) => void;
  setPrefixSelection: (path: string, listIndex: number, value: string) => void;
  clearPrefixSelections: (path: string) => void;
}

export const useCommitDraft = create<CommitDraftState>()(
  persist(
    (set) => ({
      drafts: {},
      prefixSelections: {},
      amendFor: null,
      setDraft: (path, message) =>
        set((s) => {
          const drafts = { ...s.drafts };
          if (message) drafts[path] = message;
          else delete drafts[path];
          return { drafts };
        }),
      clearDraft: (path) =>
        set((s) => {
          if (!(path in s.drafts)) return s;
          const drafts = { ...s.drafts };
          delete drafts[path];
          return { drafts };
        }),
      setAmend: (path, amend) => set({ amendFor: amend ? path : null }),
      setPrefixSelection: (path, listIndex, value) =>
        set((s) => {
          const current = [...(s.prefixSelections[path] ?? [])];
          current[listIndex] = value;
          return { prefixSelections: { ...s.prefixSelections, [path]: current } };
        }),
      clearPrefixSelections: (path) =>
        set((s) => {
          if (!(path in s.prefixSelections)) return s;
          const prefixSelections = { ...s.prefixSelections };
          delete prefixSelections[path];
          return { prefixSelections };
        }),
    }),
    {
      name: 'gitmoire-commit-drafts',
      partialize: (s) => ({ drafts: s.drafts, prefixSelections: s.prefixSelections }),
    },
  ),
);
