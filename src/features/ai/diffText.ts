import type { FileDiff } from '@darkmagicstudios/core';

const MARKS = { addition: '+', deletion: '-' } as const;

export const diffToText = (diffs: FileDiff[]): string =>
  diffs
    .map(
      (d) =>
        `--- ${d.oldPath ?? d.path}\n+++ ${d.path}\n` +
        d.hunks
          .map(
            (h) =>
              `${h.header}\n${h.lines
                .map((l) => `${MARKS[l.kind as keyof typeof MARKS] ?? ' '}${l.content}`)
                .join('\n')}`,
          )
          .join('\n'),
    )
    .join('\n\n');
