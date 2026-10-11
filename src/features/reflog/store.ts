import { create } from 'zustand';

interface ReflogState {
  open: boolean;
  refname: string;
  unreachableOnly: boolean;
  selectedOid: string | null;
  openDialog: () => void;
  closeDialog: () => void;
  setRefname: (refname: string) => void;
  setUnreachableOnly: (value: boolean) => void;
  setSelectedOid: (oid: string | null) => void;
  resetTransient: () => void;
}

const INITIAL_REFNAME = 'HEAD';

export const useReflog = create<ReflogState>((set) => ({
  open: false,
  refname: INITIAL_REFNAME,
  unreachableOnly: false,
  selectedOid: null,
  openDialog: () => set({ open: true }),
  closeDialog: () => set({ open: false, selectedOid: null }),
  setRefname: (refname) => set({ refname, selectedOid: null }),
  setUnreachableOnly: (unreachableOnly) => set({ unreachableOnly }),
  setSelectedOid: (selectedOid) => set({ selectedOid }),
  resetTransient: () =>
    set({ open: false, refname: INITIAL_REFNAME, unreachableOnly: false, selectedOid: null }),
}));
