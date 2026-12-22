import { create } from 'zustand';
import type { CommitInfo, HistoryPage, HistoryPosition } from '@darkmagicstudios/core';
import { GraphLayout, type GraphRow } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { hiddenRefsFor } from './hiddenRefs';
import { filtersActive, parseFilterTimestamp } from './GraphFindFilters';

const PAGE_SIZE = 200;
const RELOAD_MAX = 1000;

export interface GraphFilters {
  branch: string;
  matchesOnly: boolean;
}

export interface FindQuery {
  text: string;
  author: string;
  path: string;
  content: string;
  contentRegex: boolean;
  since: string;
  until: string;
}

export interface FindState extends FindQuery {
  matches: HistoryPosition[];
  truncated: boolean;
  active: number;
  loading: boolean;
}

interface GraphState {
  commits: CommitInfo[];
  rows: readonly GraphRow[];
  version: number;
  maxLane: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  filters: GraphFilters;
  find: FindState | null;
  locatedOid: string | null;
  selectedOid: string | null;
  selectedOids: string[];
  layout: GraphLayout;
  lastPath: string | null;
  pendingScrollIndex: number | null;

  reload: (path: string) => Promise<void>;
  prepare: (path: string) => void;
  loadMore: (path: string) => Promise<void>;
  setFilters: (path: string, filters: Partial<GraphFilters>) => void;
  setFind: (path: string, query: FindQuery) => Promise<string | null>;
  goToMatch: (path: string, index: number) => Promise<string | null>;
  stepFind: (path: string, direction: 1 | -1) => Promise<string | null>;
  revealCommit: (path: string, oid: string) => Promise<boolean>;
  select: (oid: string | null) => void;
  toggleSelect: (oid: string) => void;
  rangeSelect: (oid: string) => void;
  clearPendingScroll: () => void;
}

let requestSeq = 0;
let findSeq = 0;
let searchSeq = 0;
let findAfterReload = false;

const errorText = (error: unknown) =>
  (error as { message?: string } | undefined)?.message ?? String(error);

const emptyFilters = (): GraphFilters => ({ branch: '', matchesOnly: false });

export const matchFilterOf = (
  filters: GraphFilters,
  find: FindQuery | null,
): { search?: string; author?: string } => {
  if (!filters.matchesOnly || !find) return {};
  return { search: find.text || undefined, author: find.author || undefined };
};

const positionsOf = (commits: CommitInfo[]): HistoryPosition[] =>
  commits.map((commit, index) => ({ index, oid: commit.oid }));

const sameQuery = (a: FindQuery | null, b: FindQuery) =>
  a !== null &&
  a.text === b.text &&
  a.author === b.author &&
  a.path === b.path &&
  a.content === b.content &&
  a.contentRegex === b.contentRegex &&
  a.since === b.since &&
  a.until === b.until;

const findQueryActive = (query: FindQuery) =>
  Boolean(
    query.text.trim() ||
      query.author.trim() ||
      filtersActive({
        path: query.path,
        content: query.content,
        contentRegex: query.contentRegex,
        since: query.since,
        until: query.until,
      }),
  );

const historySearchPayload = (query: FindQuery, branch: string, seq: number) => ({
  search: query.text,
  author: query.author.trim() || undefined,
  branch: branch || undefined,
  path: query.path.trim() || undefined,
  content: query.content.trim() || undefined,
  contentRegex: query.contentRegex || undefined,
  since: parseFilterTimestamp(query.since, false),
  until: parseFilterTimestamp(query.until, true),
  seq,
});

export const useGraph = create<GraphState>((set, get) => {
  const appendPage = (page: HistoryPage, layout: GraphLayout) => {
    const { commits, version } = get();
    layout.add(page.commits);
    for (const commit of page.commits) commits.push(commit);
    const { filters, find } = get();
    set({
      version: version + 1,
      rows: layout.getRows(),
      maxLane: layout.maxLane,
      hasMore: page.hasMore,
      loading: false,
      error: null,
      ...(filters.matchesOnly && find
        ? { find: { ...find, matches: positionsOf(commits), truncated: page.hasMore } }
        : {}),
    });
  };

  const fetchMore = async (path: string, limit: number): Promise<boolean> => {
    const { commits, filters, find, layout } = get();
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const page = await ipc.history(path, {
        skip: commits.length,
        limit,
        branch: filters.branch || undefined,
        ...matchFilterOf(filters, find),
      });
      if (seq !== requestSeq || get().lastPath !== path || get().layout !== layout) return false;
      appendPage(page, layout);
      return true;
    } catch (error) {
      if (seq === requestSeq) set({ loading: false, error: errorText(error) });
      return false;
    }
  };

  const ensureLoaded = async (path: string, index: number): Promise<boolean> => {
    const loaded = get().commits.length;
    if (!get().hasMore || loaded > index) return true;
    return fetchMore(path, index - loaded + PAGE_SIZE);
  };

  return {
    commits: [],
    rows: [],
    version: 0,
    maxLane: 0,
    hasMore: true,
    loading: false,
    error: null,
    filters: emptyFilters(),
    find: null,
    locatedOid: null,
    selectedOid: null,
    selectedOids: [],
    layout: new GraphLayout(),
    lastPath: null,
    pendingScrollIndex: null,

    prepare: (path: string) => {
      if (get().lastPath === path) return;
      findSeq += 1;
      set({
        commits: [],
        rows: [],
        version: get().version + 1,
        maxLane: 0,
        hasMore: true,
        loading: false,
        error: null,
        selectedOid: null,
        selectedOids: [],
        filters: emptyFilters(),
        find: null,
        locatedOid: null,
        layout: new GraphLayout(),
        lastPath: path,
        pendingScrollIndex: null,
      });
    },

    reload: async (path: string) => {
      const samePath = get().lastPath === path;
      if (!samePath) {
        findSeq += 1;
        set({
          commits: [],
          rows: [],
          version: get().version + 1,
          maxLane: 0,
          hasMore: true,
          error: null,
          selectedOid: null,
          selectedOids: [],
          filters: emptyFilters(),
          find: null,
          locatedOid: null,
          layout: new GraphLayout(),
          lastPath: path,
          pendingScrollIndex: null,
        });
      }
      const { filters, find } = get();
      const matchFilter = matchFilterOf(filters, find);
      const narrowed = Boolean(filters.branch || matchFilter.search || matchFilter.author);
      const loadedCount = samePath && !narrowed ? get().commits.length : 0;
      const seq = ++requestSeq;
      set({ loading: true });
      try {
        await ipc.historySetHidden(path, hiddenRefsFor(path));
        const page = await ipc.history(path, {
          skip: 0,
          limit: Math.min(RELOAD_MAX, Math.max(PAGE_SIZE, loadedCount)),
          branch: filters.branch || undefined,
          ...matchFilter,
        });
        if (seq !== requestSeq || get().lastPath !== path) return;
        const layout = new GraphLayout();
        layout.add(page.commits);
        set({
          commits: page.commits,
          rows: layout.getRows(),
          version: get().version + 1,
          maxLane: layout.maxLane,
          hasMore: page.hasMore,
          layout,
          loading: false,
          error: null,
        });
      } catch (error) {
        if (seq === requestSeq) set({ loading: false, error: errorText(error) });
      }
    },

    loadMore: async (path: string) => {
      const { hasMore, loading } = get();
      if (!hasMore || loading) return;
      await fetchMore(path, PAGE_SIZE);
    },

    setFilters: (path, partial) => {
      set((s) => ({ filters: { ...s.filters, ...partial } }));
      void get()
        .reload(path)
        .then(() => {
          const find = get().find;
          if (find && get().lastPath === path) {
            findAfterReload = true;
            void get().setFind(path, {
              text: find.text,
              author: find.author,
              path: find.path,
              content: find.content,
              contentRegex: find.contentRegex,
              since: find.since,
              until: find.until,
            });
          }
        });
    },

    setFind: async (path, query) => {
      const text = query.text.trim();
      const author = query.author.trim();
      const wanted = {
        text,
        author,
        path: query.path.trim(),
        content: query.content.trim(),
        contentRegex: query.contentRegex,
        since: query.since.trim(),
        until: query.until.trim(),
      };
      findSeq += 1;
      const advanced = filtersActive({
        path: wanted.path,
        content: wanted.content,
        contentRegex: wanted.contentRegex,
        since: wanted.since,
        until: wanted.until,
      });
      const narrowsList = get().filters.matchesOnly && !findAfterReload && !advanced;
      findAfterReload = false;
      if (!findQueryActive(wanted)) {
        const hadFilter = narrowsList && get().find !== null;
        set({ find: null, locatedOid: null });
        if (hadFilter) await get().reload(path);
        return null;
      }
      const seq = findSeq;
      searchSeq += 1;
      const cancelSeq = searchSeq;
      const { filters } = get();
      set((s) => ({
        find: {
          ...wanted,
          matches: sameQuery(s.find, wanted) && s.find ? s.find.matches : [],
          truncated: sameQuery(s.find, wanted) && s.find ? s.find.truncated : false,
          active: sameQuery(s.find, wanted) && s.find ? s.find.active : 0,
          loading: true,
        },
      }));
      try {
        if (narrowsList) {
          await get().reload(path);
          if (seq !== findSeq || get().lastPath !== path) return null;
          const { commits, hasMore } = get();
          set({ find: { ...wanted, matches: positionsOf(commits), truncated: hasMore, active: 0, loading: false } });
          if (commits.length === 0) return null;
          return get().goToMatch(path, 0);
        }
        const result = await ipc.historySearch(path, historySearchPayload(wanted, filters.branch, cancelSeq));
        if (seq !== findSeq || get().lastPath !== path) return null;
        set({ find: { ...wanted, matches: result.matches, truncated: result.truncated, active: 0, loading: false } });
        if (result.matches.length === 0) return null;
        return get().goToMatch(path, 0);
      } catch {
        if (seq === findSeq) set((s) => (s.find ? { find: { ...s.find, loading: false } } : {}));
        return null;
      }
    },

    goToMatch: async (path, index) => {
      const find = get().find;
      const target = find?.matches[index];
      if (!find || !target) return null;
      set({ find: { ...find, active: index } });
      const wanted = get().filters.matchesOnly ? index : target.index;
      const ok = await ensureLoaded(path, wanted);
      if (!ok || get().lastPath !== path) return null;
      const commits = get().commits;
      const at =
        commits[wanted]?.oid === target.oid
          ? wanted
          : commits.findIndex((c) => c.oid === target.oid);
      if (at === -1) return null;
      get().select(target.oid);
      set({ pendingScrollIndex: at, locatedOid: target.oid });
      return target.oid;
    },

    revealCommit: async (path, oid) => {
      const target = await ipc.historyPosition(path, oid);
      if (!target || get().lastPath !== path) return false;
      const ok = await ensureLoaded(path, target.index);
      if (!ok || get().lastPath !== path) return false;
      const commits = get().commits;
      const at =
        commits[target.index]?.oid === target.oid
          ? target.index
          : commits.findIndex((c) => c.oid === target.oid);
      if (at === -1) return false;
      get().select(target.oid);
      set({ pendingScrollIndex: at, locatedOid: target.oid });
      return true;
    },

    stepFind: async (path, direction) => {
      let find = get().find;
      if (!find || find.matches.length === 0) return null;
      if (get().filters.matchesOnly && direction > 0 && find.active === find.matches.length - 1 && get().hasMore) {
        await get().loadMore(path);
        find = get().find;
        if (!find) return null;
      }
      return get().goToMatch(path, (find.active + direction + find.matches.length) % find.matches.length);
    },

    select: (oid) => set({ selectedOid: oid, selectedOids: oid ? [oid] : [], locatedOid: null }),

    clearPendingScroll: () => set({ pendingScrollIndex: null }),

    toggleSelect: (oid) =>
      set((s) => ({
        selectedOid: oid,
        locatedOid: null,
        selectedOids: s.selectedOids.includes(oid)
          ? s.selectedOids.filter((o) => o !== oid)
          : [...s.selectedOids, oid],
      })),

    rangeSelect: (oid) =>
      set((s) => {
        const anchorIdx = s.selectedOid ? s.commits.findIndex((c) => c.oid === s.selectedOid) : -1;
        const clickedIdx = s.commits.findIndex((c) => c.oid === oid);
        if (clickedIdx < 0) return s;
        if (anchorIdx < 0) return { selectedOid: oid, selectedOids: [oid] };
        const [lo, hi] = anchorIdx <= clickedIdx ? [anchorIdx, clickedIdx] : [clickedIdx, anchorIdx];
        return { selectedOids: s.commits.slice(lo, hi + 1).map((c) => c.oid) };
      }),
  };
});
