import { toast } from 'sonner';
import {
  forgeCommitUrl,
  forgeFileUrl,
  parseForgeRemote,
  parseRemote,
  pickForgeRemote,
  type ForgeRemote,
  type LineRange,
} from '@darkmagicstudios/core';
import { ipc, openExternal } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';

export async function resolveForgeRemote(): Promise<ForgeRemote | null> {
  const { remotes, branches } = useRepo.getState();
  const headUpstream = branches.find((b) => !b.isRemote && b.isHead)?.upstream ?? null;
  const origin = pickForgeRemote(remotes, headUpstream);
  if (!origin) return null;
  const direct = parseForgeRemote(origin.url);
  if (direct) return direct;
  try {
    const parsed = parseRemote(origin.url);
    if (!parsed) return null;
    const host = parsed.host.toLowerCase().split(':')[0];
    const accounts = await ipc.accountList();
    const matched = accounts.find((account) => account.host.toLowerCase().split(':')[0] === host);
    return parseForgeRemote(origin.url, { accountProvider: matched?.provider ?? null });
  } catch {
    return null;
  }
}

export async function commitWebUrl(oid: string): Promise<string | null> {
  const remote = await resolveForgeRemote();
  return remote ? forgeCommitUrl(remote, oid) : null;
}

export async function fileWebUrl(rev: string, path: string, lines?: LineRange | null): Promise<string | null> {
  const remote = await resolveForgeRemote();
  return remote ? forgeFileUrl(remote, rev, path, lines) : null;
}

export async function openCommitOnForge(oid: string): Promise<void> {
  const url = await commitWebUrl(oid);
  if (!url) {
    toast.error('No supported forge remote found for this repository');
    return;
  }
  await openExternal(url);
}

export async function copyFilePermalink(rev: string, path: string, lines?: LineRange | null): Promise<void> {
  const url = await fileWebUrl(rev, path, lines);
  if (!url) {
    toast.error('No supported forge remote found for this repository');
    return;
  }
  await navigator.clipboard.writeText(url);
  toast.success('Permalink copied');
}
