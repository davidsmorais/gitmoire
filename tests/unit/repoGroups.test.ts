import { describe, expect, it } from 'vitest';
import {
  UNGROUPED_TAB_GROUP,
  assignmentKeyForPath,
  buildTabGroupSegments,
  groupIdForPath,
  pathForJumpSlot,
  reposMatchingGroup,
  sanitizeRepoGroupAssignments,
  sanitizeRepoJumpShortcuts,
  sanitizeRepositoryGroups,
} from '@/features/repository/repoGroups';

describe('repoGroups', () => {
  it('sanitizes repository groups', () => {
    const groups = sanitizeRepositoryGroups([
      { id: 'a', name: 'Core', colorId: '3' },
      { id: '', name: 'Bad', colorId: '0' },
      { id: 'b', name: 'Apps', colorId: '99' },
    ]);
    expect(groups).toEqual([
      { id: 'a', name: 'Core', colorId: '3' },
      { id: 'b', name: 'Apps', colorId: '0' },
    ]);
  });

  it('resolves worktree assignment via main path', () => {
    const assignments = { '/main': 'g1' };
    const mains = { '/wt': '/main' };
    expect(assignmentKeyForPath('/wt', mains)).toBe('/main');
    expect(groupIdForPath('/wt', assignments, mains)).toBe('g1');
  });

  it('resolves assignments stored with a different path spelling', () => {
    expect(groupIdForPath('c:/dev/repo/', { 'C:\\Dev\\Repo': 'g1' }, {})).toBe('g1');
  });

  it('builds tab segments in tab order', () => {
    const groups = [{ id: 'g1', name: 'Core', colorId: '1' as const }];
    const assignments = { '/a': 'g1', '/b': 'g1', '/c': 'g2' };
    const segments = buildTabGroupSegments(['/a', '/c', '/b'], groups, assignments, {});
    expect(segments.map((s) => s.groupId)).toEqual(['g1', 'g2']);
    expect(segments[0]?.paths).toEqual(['/a', '/b']);
  });

  it('matches repos in group including ungrouped', () => {
    const paths = ['/a', '/b', '/c'];
    const assignments = { '/a': 'g1' };
    expect(reposMatchingGroup('g1', paths, assignments, {})).toEqual(['/a']);
    expect(reposMatchingGroup(UNGROUPED_TAB_GROUP, paths, assignments, {})).toEqual(['/b', '/c']);
  });

  it('resolves pinned jump slot among open tabs', () => {
    const shortcuts = { '/pinned': 3, '/other': 1 };
    expect(pathForJumpSlot(3, ['/first', '/pinned'], shortcuts, {})).toBe('/pinned');
    expect(pathForJumpSlot(2, ['/first', '/pinned'], shortcuts, {})).toBeNull();
  });

  it('sanitizes jump shortcuts', () => {
    expect(sanitizeRepoJumpShortcuts({ '/a': 2, '/b': 11, '/c': '4' })).toEqual({
      '/a': 2,
      '/c': 4,
    });
    expect(sanitizeRepoGroupAssignments({ '/a': 'g1', '/b': '' })).toEqual({ '/a': 'g1' });
  });
});
