import { create } from 'zustand';

export interface AgentsFilePreviewTarget {
  repoPath: string;
  file: string;
  staged: boolean;
  unstaged: boolean;
}

interface AgentsFilePreviewState {
  target: AgentsFilePreviewTarget | null;
  open: (target: AgentsFilePreviewTarget) => void;
  close: () => void;
}

export const useAgentsFilePreview = create<AgentsFilePreviewState>()((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
