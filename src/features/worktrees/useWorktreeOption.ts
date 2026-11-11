import { useState } from 'react';

const read = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/** Remembers the "Run in a new worktree" checkbox per dialog. */
export const useWorktreeOption = (dialog: 'addAgent' | 'orchestrator') => {
  const key = `gitmoire.worktreeLaunch.${dialog}`;
  const [checked, setChecked] = useState(() => read(key));
  const update = (value: boolean) => {
    setChecked(value);
    try {
      localStorage.setItem(key, value ? '1' : '0');
    } catch {}
  };
  return [checked, update] as const;
};
