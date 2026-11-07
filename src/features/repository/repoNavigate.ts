let toRepo: (() => void) | null = null;

export function setRepoNavigate(fn: (() => void) | null): void {
  toRepo = fn;
}

export function navigateToRepo(): void {
  toRepo?.();
}
