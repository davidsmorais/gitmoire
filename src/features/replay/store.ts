import { create } from 'zustand';

interface ReplayState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useReplay = create<ReplayState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
