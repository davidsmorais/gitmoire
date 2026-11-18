interface StatTileProps {
  label: string;
  value: string;
  hint?: string;
}

export function StatTile({ label, value, hint }: StatTileProps) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-border-subtle bg-surface-raised px-3 py-2">
      <span className="truncate text-xs text-muted">{label}</span>
      <span className="truncate text-lg font-semibold">{value}</span>
      {hint && <span className="truncate text-xs text-faint">{hint}</span>}
    </div>
  );
}
