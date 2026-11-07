import { create } from 'zustand';

interface PatchState {
  open: boolean;
  initialText: string;
  openDialog: (initialText?: string) => void;
  closeDialog: () => void;
}

export const usePatch = create<PatchState>((set) => ({
  open: false,
  initialText: '',
  openDialog: (initialText = '') => set({ open: true, initialText }),
  closeDialog: () => set({ open: false, initialText: '' }),
}));
