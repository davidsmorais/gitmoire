import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@darkmagicstudios/design-system';
import { FastForward, GitMerge, ListRestart, MoveRight } from 'lucide-react';
import {
  describeBranchDropDialog,
  type BranchDropActionKind,
  type BranchDropState,
} from '@/features/repository/branchDrop';

interface BranchDropDialogProps {
  drop: BranchDropState | null;
  headBranch: string | null;
  onClose: () => void;
  onSelect: (action: BranchDropActionKind) => void;
}

export function BranchDropDialog({
  drop,
  headBranch,
  onClose,
  onSelect,
}: BranchDropDialogProps) {
  const checkoutNote = (branch: string) =>
    headBranch && headBranch !== branch ? ` · checks out ${branch} first` : '';

  return (
    <Dialog open={drop !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Badge tone="info" className="min-w-0 max-w-44">
              <span className="truncate">{drop?.source}</span>
            </Badge>
            <MoveRight className="size-3.5 shrink-0 text-faint" />
            <Badge tone="success" className="min-w-0 max-w-44">
              <span className="truncate">{drop?.target}</span>
            </Badge>
          </DialogTitle>
          <DialogDescription>
            {drop ? describeBranchDropDialog(drop.source, drop.target, headBranch) : ''}
          </DialogDescription>
        </DialogHeader>
        {drop && (
          <div className="flex flex-col gap-2">
            <Button
              className="h-auto justify-start whitespace-normal py-2"
              onClick={() => onSelect('mergeSourceIntoTarget')}
            >
              <GitMerge className="shrink-0" />
              <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                <span className="max-w-full truncate">
                  Merge {drop.source} into {drop.target}
                </span>
                <span className="text-[11px] font-normal opacity-75">
                  Records a merge commit on {drop.target}
                  {checkoutNote(drop.target)}
                </span>
              </span>
            </Button>
            <Button
              variant="secondary"
              className="h-auto justify-start whitespace-normal py-2"
              onClick={() => onSelect('squashMergeSourceIntoTarget')}
            >
              <GitMerge className="shrink-0" />
              <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                <span className="max-w-full truncate">
                  Squash merge {drop.source} into {drop.target}
                </span>
                <span className="text-[11px] font-normal text-muted">
                  Stages one commit on {drop.target} with a combined message
                  {checkoutNote(drop.target)}
                </span>
              </span>
            </Button>
            {!drop.sourceIsRemote && (
              <Button
                variant="secondary"
                className="h-auto justify-start whitespace-normal py-2"
                onClick={() => onSelect('mergeTargetIntoSource')}
              >
                <GitMerge className="shrink-0" />
                <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                  <span className="max-w-full truncate">
                    Merge {drop.target} into {drop.source}
                  </span>
                  <span className="text-[11px] font-normal text-muted">
                    Records a merge commit on {drop.source}
                    {checkoutNote(drop.source)}
                  </span>
                </span>
              </Button>
            )}
            {drop.canFf && (
              <Button
                variant="secondary"
                className="h-auto justify-start whitespace-normal py-2"
                onClick={() => onSelect('fastForwardTargetToSource')}
              >
                <FastForward className="shrink-0" />
                <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                  <span className="max-w-full truncate">
                    Fast-forward {drop.target} to {drop.source}
                  </span>
                  <span className="text-[11px] font-normal text-muted">
                    Moves {drop.target} without creating a merge commit
                    {checkoutNote(drop.target)}
                  </span>
                </span>
              </Button>
            )}
            {!drop.sourceIsRemote && (
              <Button
                variant="secondary"
                className="h-auto justify-start whitespace-normal py-2"
                onClick={() => onSelect('rebaseSourceOntoTarget')}
              >
                <ListRestart className="shrink-0" />
                <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                  <span className="max-w-full truncate">
                    Rebase {drop.source} onto {drop.target}
                  </span>
                  <span className="text-[11px] font-normal text-muted">
                    Replays {drop.source}'s commits on top of {drop.target} — rewrites history
                    {checkoutNote(drop.source)}
                  </span>
                </span>
              </Button>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
