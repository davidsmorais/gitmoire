import { GitBranch } from 'lucide-react';
import { Checkbox, Input } from '@darkmagicstudios/design-system';
import { branchNameError } from './agentBranchName';

interface Props {
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  branch: string;
  onBranchChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export const WorktreeOption = ({ checked, onCheckedChange, branch, onBranchChange, placeholder, disabled }: Props) => {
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
        </>
      )}
    </div>
  );
};
