import { useMemo } from 'react';
import { layoutGraph, type FileDiff } from '@darkmagicstudios/core';
import { DiffViewer } from '@/features/diff/DiffViewer';
import { CommitRow, GraphTailDefs } from '@/features/graph/GraphRow';
import { gutterWidthFor, laneWidthFor } from '@/features/graph/laneGeometry';
import type { ReflogPreview } from '@/core/ipc';

const COLUMNS = { refs: false, message: true, author: false, hash: true, date: false };

export function TimeMachinePreview({ history, diffs }: { history: ReflogPreview | null; diffs: FileDiff[] }) {
  const graph = useMemo(() => layoutGraph(history?.commits ?? []), [history]);
  const laneWidth = laneWidthFor(graph.maxLane);
  const gutterWidth = gutterWidthFor(graph.maxLane, laneWidth);

  return (
    <section aria-label="Read-only preview" className="max-h-[42%] min-h-0 shrink overflow-auto rounded-md border border-border-subtle">
      {history && (
        <>
          <p className="px-3 py-2 text-xs text-muted">
            {history.gained === null ? 'Previous commit is no longer available.' : (
              `${history.gained} gained · ${history.lost} lost`
            )}
          </p>
          <GraphTailDefs />
          {graph.rows.map((row, i) => (
            <CommitRow
              key={row.node.oid}
              commit={history.commits[i]}
              row={row}
              gutterWidth={gutterWidth}
              laneWidth={laneWidth}
              selected={i === 0}
              columns={COLUMNS}
              showTail={false}
              onSelect={() => undefined}
              onContextMenu={(event) => event.preventDefault()}
              onCheckoutRef={() => undefined}
              onRefMenu={(event) => event.preventDefault()}
              onResetToRemote={() => undefined}
            />
          ))}
        </>
      )}
      <p className="border-t border-border-subtle px-3 py-2 text-xs text-muted">
        {diffs.length === 0 ? 'No file changes to preview.' : 'File changes'}
      </p>
      {diffs.map((file, i) => (
        <details key={`${file.path}:${i}`} className="border-t border-border-subtle">
          <summary className="cursor-pointer px-3 py-2 text-xs">
            {file.path} <span className="text-faint">+{file.additions} −{file.deletions}</span>
          </summary>
          <DiffViewer diff={file} />
        </details>
      ))}
    </section>
  );
}
