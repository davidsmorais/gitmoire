import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CoAuthor } from '@darkmagicstudios/core';

export const MESSAGE_HISTORY_LIMIT = 25;

export function pushMessageHistory(history: string[], message: string): string[] {
  const text = message.trim();
  if (!text) return history;
  return [text, ...history.filter((entry) => entry !== text)].slice(0, MESSAGE_HISTORY_LIMIT);
}

interface CommitDraftState {
  drafts: Record<string, string>;
  prefixSelections: Record<string, string[]>;
  history: Record<string, string[]>;
  recentCoAuthors: CoAuthor[];
  amendFor: string | null;
  setDraft: (path: string, message: string) => void;
  clearDraft: (path: string) => void;
  pushHistory: (path: string, message: string) => void;
  rememberCoAuthors: (authors: CoAuthor[]) => void;
  setAmend: (path: string, amend: boolean) => void;
  setPrefixSelection: (path: string, listIndex: number, value: string) => void;
  clearPrefixSelections: (path: string) => void;
}

export const useCommitDraft = create<CommitDraftState>()(
  persist(
    (set) => ({
      drafts: {},
      prefixSelections: {},
      history: {},
      recentCoAuthors: [],
      amendFor: null,
      rememberCoAuthors: (authors) =>
        set((s) => {
          const fresh = authors.map((a) => a.email.toLowerCase());
          const kept = s.recentCoAuthors.filter((a) => !fresh.includes(a.email.toLowerCase()));
          return { recentCoAuthors: [...authors, ...kept].slice(0, 12) };
        }),
      pushHistory: (path, message) =>
        set((s) => ({ history: { ...s.history, [path]: pushMessageHistory(s.history[path] ?? [], message) } })),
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
      partialize: (s) => ({ drafts: s.drafts, prefixSelections: s.prefixSelections, history: s.history, recentCoAuthors: s.recentCoAuthors }),
    },
  ),
);
