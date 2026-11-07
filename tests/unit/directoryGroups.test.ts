import { describe, expect, it } from 'vitest';
import { plannedDirectoryAssignments } from '@/features/repository/directoryGroups';

const repos = [
  { path: '/work/a', directoryId: 'd1' },
  { path: '/work/b', directoryId: 'd1' },
  { path: '/oss/c', directoryId: 'd2' },
];

describe('plannedDirectoryAssignments', () => {
  it('assigns unassigned repos to their directory default group', () => {
    expect(plannedDirectoryAssignments(repos, { d1: 'g1' }, {}, new Set(['g1']))).toEqual({
      '/work/a': 'g1',
      '/work/b': 'g1',
    });
  });

  it('keeps explicit assignments and ignores unknown groups', () => {
    expect(plannedDirectoryAssignments(repos, { d1: 'g1', d2: 'gone' }, { '/work/a': 'g2' }, new Set(['g1', 'g2']))).toEqual({
      '/work/b': 'g1',
    });
  });

  it('does not reassign a repo the user already removed from a group', () => {
    expect(plannedDirectoryAssignments(repos, { d1: 'g1' }, {}, new Set(['g1']), { '/work/a': 'g1' })).toEqual({
      '/work/b': 'g1',
    });
  });
});
