import { useEffect } from 'react';
import { Shield, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { Badge, Hint, cn } from '@darkmagicstudios/design-system';
import type { CommitInfo, CommitSignatureStatusKind } from '@darkmagicstudios/core';
import { useSignatureStore } from '@/features/inspector/signatureStore';

const toneOf = (
  status: CommitSignatureStatusKind,
): 'neutral' | 'success' | 'danger' | 'info' => {
  if (status === 'verified') return 'success';
  if (status === 'invalid') return 'danger';
  if (status === 'unknown') return 'neutral';
  if (status === 'signed') return 'info';
  return 'neutral';
};

const labelOf = (status: CommitSignatureStatusKind): string => {
  if (status === 'verified') return 'Verified signature';
  if (status === 'invalid') return 'Invalid signature';
  if (status === 'unknown') return 'Signature not verified';
  if (status === 'signed') return 'Signed commit';
  return 'Unsigned';
};

const IconOf = ({ status }: { status: CommitSignatureStatusKind }) => {
  if (status === 'verified') return <ShieldCheck className="size-3 shrink-0" />;
  if (status === 'invalid') return <ShieldAlert className="size-3 shrink-0" />;
  if (status === 'unknown') return <ShieldQuestion className="size-3 shrink-0" />;
  if (status === 'signed') return <Shield className="size-3 shrink-0" />;
  return <Shield className="size-3 shrink-0 opacity-60" />;
};

export function CommitSignatureBadge({ repoPath, commit }: { repoPath: string; commit: CommitInfo }) {
  const cached = useSignatureStore((s) => s.byRepo[repoPath]?.[commit.oid]);
  const verify = useSignatureStore((s) => s.verify);
  useEffect(() => {
    if (!repoPath || !commit.hasSignature) return;
    void verify(repoPath, commit.oid, commit.hasSignature);
  }, [repoPath, commit.oid, commit.hasSignature, verify]);
  const status: CommitSignatureStatusKind = commit.hasSignature
    ? (cached ?? 'signed')
    : 'unsigned';
  return (
    <Hint label={labelOf(status)}>
      <Badge tone={toneOf(status)} className={cn('h-6 gap-1 px-1.5 text-[10px]')}>
        <IconOf status={status} />
        <span className="capitalize">{status === 'unsigned' ? 'unsigned' : status}</span>
      </Badge>
    </Hint>
  );
}
