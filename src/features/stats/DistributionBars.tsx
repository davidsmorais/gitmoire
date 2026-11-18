interface DistributionBarsProps {
  labels: string[];
  values: number[];
  ariaLabel: string;
  showEvery?: number;
}

export function DistributionBars({ labels, values, ariaLabel, showEvery = 1 }: DistributionBarsProps) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-28 items-end gap-[3px]" role="img" aria-label={ariaLabel}>
      {values.map((value, index) => (
        <div key={labels[index]} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <div
            title={`${labels[index]}: ${value}`}
            className="w-full rounded-[2px] bg-primary/80"
            style={{ height: `${Math.max(value > 0 ? 4 : 1, (value / max) * 100)}%`, opacity: value > 0 ? 1 : 0.25 }}
          />
          <span className="h-3 text-[10px] leading-3 text-faint">{index % showEvery === 0 ? labels[index] : ''}</span>
        </div>
      ))}
    </div>
  );
}
