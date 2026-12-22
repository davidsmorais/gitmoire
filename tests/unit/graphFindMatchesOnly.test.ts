import { beforeEach, describe, expect, it, vi } from 'vitest';

const commit = (oid: string) => ({
  oid,
  shortOid: oid.slice(0, 7),
  summary: oid,
  message: oid,
  author: { name: 'a', email: 'a@x', time: 0 },
  parents: [],
  refs: [],
});

describe('graph find with matchesOnly', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  const setup = async () => {
    const history = vi.fn(async () => ({ commits: [commit('aaa1111'), commit('bbb2222')], hasMore: false }));
    const historySearch = vi.fn(async () => ({ matches: [], truncated: false }));
    vi.doMock('@/core/ipc', () => ({
      ipc: { history, historySearch, historySetHidden: vi.fn(async () => undefined) },
    }));
    vi.doMock('@/features/graph/hiddenRefs', () => ({ hiddenRefsFor: () => [] }));
    const { useGraph } = await import('@/features/graph/store');
    return { useGraph, history, historySearch };
  };

  it('makes one history request and no search per query change', async () => {
    const { useGraph, history, historySearch } = await setup();
    await useGraph.getState().reload('/repo');
    useGraph.setState({ filters: { branch: '', matchesOnly: true } });
    history.mockClear();
    await useGraph.getState().setFind('/repo', {
      text: 'fix',
      author: '',
      path: '',
      content: '',
      contentRegex: false,
      since: '',
      until: '',
    });
    expect(history).toHaveBeenCalledTimes(1);
    expect(historySearch).not.toHaveBeenCalled();
    const find = useGraph.getState().find;
    expect(find?.matches.map((m) => m.oid)).toEqual(['aaa1111', 'bbb2222']);
    expect(find?.loading).toBe(false);
    expect(find?.truncated).toBe(false);
  });

  it('still uses the history search when matchesOnly is off', async () => {
    const { useGraph, historySearch } = await setup();
    await useGraph.getState().reload('/repo');
    await useGraph.getState().setFind('/repo', {
      text: 'fix',
      author: '',
      path: '',
      content: '',
      contentRegex: false,
      since: '',
      until: '',
    });
    expect(historySearch).toHaveBeenCalledTimes(1);
  });
});
