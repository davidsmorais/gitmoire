import { create } from 'zustand';
import type { CommitSignatureStatusKind } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

type RepoCache = Record<string, CommitSignatureStatusKind>;

interface SignatureState {
  byRepo: Record<string, RepoCache>;
  loading: Record<string, boolean>;
  verify: (repoPath: string, oid: string, hasSignature: boolean) => Promise<CommitSignatureStatusKind>;
}

const loadingKey = (repoPath: string, oid: string) => `${repoPath}\u0000${oid}`;

export const useSignatureStore = create<SignatureState>((set, get) => ({
  byRepo: {},
  loading: {},
  verify: async (repoPath, oid, hasSignature) => {
    if (!hasSignature) return 'unsigned';
    const cached = get().byRepo[repoPath]?.[oid];
    if (cached) return cached;
    const loadKey = loadingKey(repoPath, oid);
    if (get().loading[loadKey]) {
      return new Promise((resolve) => {
        const tick = () => {
          const hit = get().byRepo[repoPath]?.[oid];
          if (hit) {
            resolve(hit);
            return;
          }
          if (!get().loading[loadKey]) {
            resolve('signed');
            return;
          }
          window.setTimeout(tick, 40);
        };
        tick();
      });
    }
    set((state) => ({ loading: { ...state.loading, [loadKey]: true } }));
    try {
      const result = await ipc.commitVerifySignature(repoPath, oid);
      set((state) => ({
        byRepo: {
          ...state.byRepo,
          [repoPath]: { ...(state.byRepo[repoPath] ?? {}), [oid]: result.status },
        },
      }));
      return result.status;
    } catch {
      const status: CommitSignatureStatusKind = 'unknown';
      set((state) => ({
        byRepo: {
          ...state.byRepo,
          [repoPath]: { ...(state.byRepo[repoPath] ?? {}), [oid]: status },
        },
      }));
      return status;
    } finally {
      set((state) => {
        const next = { ...state.loading };
        delete next[loadKey];
        return { loading: next };
      });
    }
  },
}));
