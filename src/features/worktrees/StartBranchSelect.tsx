import type { BranchInfo } from '@darkmagicstudios/core';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@darkmagicstudios/design-system';

const CURRENT = '__current';

interface Props {
  branches: BranchInfo[];
  value: string | null;
  onChange: (value: string | null) => void;
  label: string;
  hint?: string;
  currentLabel?: string;
  disabled?: boolean;
}

export const StartBranchSelect = ({
  branches,
  value,
  onChange,
  label,
  hint,
  currentLabel,
  disabled,
}: Props) => {
  const locals = branches.filter((b) => !b.isRemote && !b.name.endsWith('/HEAD'));
  const remotes = branches.filter((b) => b.isRemote && !b.name.endsWith('/HEAD'));
  const current = currentLabel || 'Current checkout';
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <span className="font-medium text-muted">{label}</span>
      <Select
        disabled={disabled}
        value={value ?? CURRENT}
        onValueChange={(next) => onChange(next === CURRENT ? null : next)}
      >
        <SelectTrigger className="h-8 font-mono text-xs" aria-label={label}>
          <SelectValue placeholder={current} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={CURRENT}>{current}</SelectItem>
          {locals.map((branch) => (
            <SelectItem key={branch.name} value={branch.name}>
              <span className="font-mono">{branch.name}</span>
            </SelectItem>
          ))}
          {remotes.map((branch) => (
            <SelectItem key={branch.name} value={branch.name}>
              <span className="font-mono">{branch.name}</span>
              <span className="ml-2 text-[10px] text-faint">remote</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <span className="text-[11px] text-faint [overflow-wrap:anywhere]">{hint}</span>}
    </div>
  );
};
