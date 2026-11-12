import { GitBranch } from 'lucide-react';
import type { BranchInfo } from '@darkmagicstudios/core';
import { Checkbox, Input } from '@darkmagicstudios/design-system';
import { branchNameError } from './agentBranchName';
import { StartBranchSelect } from './StartBranchSelect';

interface Props {
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  branch: string;
  onBranchChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  branches?: BranchInfo[];
  base?: string | null;
  onBaseChange?: (value: string | null) => void;
  currentBranch?: string | null;
}

export const WorktreeOption = ({
  checked,
  onCheckedChange,
  branch,
  onBranchChange,
  placeholder,
  disabled,
  branches = [],
  base = null,
  onBaseChange,
  currentBranch = null,
}: Props) => {
  const error = checked && branch.trim() ? branchNameError(branch) : null;
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <label className="flex items-center gap-2 text-muted">
        <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => onCheckedChange(v === true)} />
        <GitBranch className="size-3.5" /> Run in a new worktree
      </label>
      {checked && (
        <>
          <Input
            value={branch}
            disabled={disabled}
            onChange={(e) => onBranchChange(e.target.value)}
            placeholder={placeholder}
            aria-label="Worktree branch name"
            className="h-8 font-mono text-xs"
          />
          {error && <span className="text-[11px] text-danger">{error}</span>}
          {onBaseChange && (
            <StartBranchSelect
              label="Start from"
              branches={branches}
              value={base}
              onChange={onBaseChange}
              currentLabel={currentBranch ? `Current branch · ${currentBranch}` : 'Current checkout'}
              hint="The new worktree branch begins from this one."
              disabled={disabled}
            />
          )}
        </>
      )}
    </div>
  );
};
