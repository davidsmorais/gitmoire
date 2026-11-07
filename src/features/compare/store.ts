import { create } from 'zustand';

interface CompareState {
  open: boolean;
  base: string;
  head: string;
  openCompare: (base: string, head: string) => void;
  closeCompare: () => void;
}

export const useCompare = create<CompareState>((set) => ({
  open: false,
  base: '',
  head: '',
  openCompare: (base, head) => set({ open: true, base, head }),
  closeCompare: () => set({ open: false }),
}));
