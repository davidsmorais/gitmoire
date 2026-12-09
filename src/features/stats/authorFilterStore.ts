import { create } from 'zustand';
import type { Contributor } from '@darkmagicstudios/core';

interface AuthorFilterState {
  byRepo: Record<string, string[]>;
  setAuthors: (repoPath: string, emails: string[]) => void;
  clear: (repoPath: string) => void;
}

const normalize = (emails: readonly string[]): string[] => [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];

export const useAuthorFilter = create<AuthorFilterState>()((set) => ({
  byRepo: {},
  setAuthors: (repoPath, emails) => set((state) => ({ byRepo: { ...state.byRepo, [repoPath]: normalize(emails) } })),
  clear: (repoPath) =>
    set((state) => {
      const { [repoPath]: _removed, ...rest } = state.byRepo;
      return { byRepo: rest };
    }),
}));

const NO_AUTHORS: string[] = [];

export const selectAuthors = (repoPath: string | null) => (state: AuthorFilterState): string[] =>
  (repoPath ? state.byRepo[repoPath] : undefined) ?? NO_AUTHORS;

export interface AuthorOption {
  key: string;
  name: string;
  emails: string[];
  commits: number;
}

export const buildAuthorOptions = (contributors: readonly Contributor[], aliases: readonly string[]): AuthorOption[] => {
  const aliasSet = new Set(aliases.map((alias) => alias.trim().toLowerCase()).filter(Boolean));
  const options = new Map<string, AuthorOption>();
  for (const contributor of contributors) {
    const email = contributor.email.trim().toLowerCase();
    if (!email) continue;
    const key = aliasSet.has(email) ? '\u0000aliases' : email;
    const existing = options.get(key);
    if (!existing) {
      options.set(key, { key, name: contributor.name, emails: [email], commits: contributor.commits });
      continue;
    }
    if (!existing.emails.includes(email)) existing.emails.push(email);
    if (contributor.commits > existing.commits && key !== '\u0000aliases') existing.name = contributor.name;
    existing.commits += contributor.commits;
  }
  return [...options.values()].sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
};

export const toggleAuthorOption = (selected: readonly string[], option: AuthorOption): string[] => {
  const current = new Set(selected);
  const on = option.emails.every((email) => current.has(email));
  for (const email of option.emails) {
    if (on) current.delete(email);
    else current.add(email);
  }
  return [...current];
};

export const authorsQuery = (selected: readonly string[]): string[] | null => (selected.length > 0 ? [...selected] : null);

export const subjectOf = (selected: readonly string[], contributors: readonly Contributor[]): { name: string; email: string } | null => {
  const emails = new Set(selected);
  if (emails.size === 0) return null;
  const matches = contributors.filter((contributor) => emails.has(contributor.email.trim().toLowerCase()));
  if (matches.length === 0) return null;
  const lead = matches.reduce((best, entry) => (entry.commits > best.commits ? entry : best));
  const people = new Set(matches.map((entry) => entry.name.trim().toLowerCase()));
  if (people.size > 1) return null;
  return { name: lead.name, email: lead.email.trim().toLowerCase() };
};
