import { formatCompact, type Contributor } from '@darkmagicstudios/core';
import { formatDay } from './dates';
import { ShowMore, useSectionLimit } from './ShowMore';

interface ContributorsTableProps {
  contributors: Contributor[];
}

export function ContributorsTable({ contributors }: ContributorsTableProps) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(contributors);
  if (contributors.length === 0) return <p className="py-4 text-center text-sm text-faint">No contributors in this range.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-faint">
          <tr>
            <th className="py-1 pr-3 font-normal">Author</th>
            <th className="px-2 py-1 text-right font-normal">Commits</th>
            <th className="px-2 py-1 text-right font-normal">Added</th>
            <th className="px-2 py-1 text-right font-normal">Removed</th>
            <th className="px-2 py-1 font-normal">First</th>
            <th className="py-1 pl-2 font-normal">Last</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((contributor) => (
            <tr key={contributor.email} className="border-t border-border-subtle">
              <td className="max-w-56 truncate py-1 pr-3" title={contributor.email}>
                {contributor.name}
              </td>
              <td className="px-2 py-1 text-right tabular-nums">{contributor.commits}</td>
              <td className="px-2 py-1 text-right tabular-nums text-success">+{formatCompact(contributor.additions)}</td>
              <td className="px-2 py-1 text-right tabular-nums text-danger">−{formatCompact(contributor.deletions)}</td>
              <td className="whitespace-nowrap px-2 py-1 text-muted">{formatDay(contributor.first)}</td>
              <td className="whitespace-nowrap py-1 pl-2 text-muted">{formatDay(contributor.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}
