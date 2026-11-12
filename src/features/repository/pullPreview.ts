import type { PullPreview } from '@/core/ipc';

const LISTED_FILES = 6;

export const pullPreviewNeedsWarning = (preview: PullPreview): boolean =>
  preview.conflictFiles.length > 0 || preview.dirtyFiles.length > 0;

export const summarizeFiles = (files: string[]): string => {
  const shown = files.slice(0, LISTED_FILES).join(', ');
  const rest = files.length - LISTED_FILES;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
};

export const describePullPreview = (preview: PullPreview): string => {
  const verb =
    preview.mode === 'rebase' ? 'rebase onto' : preview.mode === 'fast_forward' ? 'fast-forward to' : 'merge';
  const parts: string[] = [];
  if (preview.conflictFiles.length > 0) {
    parts.push(
      `A ${verb} ${preview.upstream} would conflict in ${summarizeFiles(preview.conflictFiles)}. You will resolve them after the pull starts.`,
    );
  }
  if (preview.dirtyFiles.length > 0) {
    const blocked =
      preview.mode === 'rebase'
        ? 'A rebase needs a clean tree, so these local changes are in the way'
        : 'Incoming changes touch files you have edited';
    parts.push(`${blocked}: ${summarizeFiles(preview.dirtyFiles)}.`);
  }
  return parts.join(' ');
};

export const pullStashMessage = (preview: PullPreview): string => `Before pull: ${preview.upstream}`;
