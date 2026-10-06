import { toast } from 'sonner';

const COUNT_KEY = 'gitmoire.commitCount';
const WITCHING_START = 0;
const WITCHING_END = 3;
const LUCKY_COMMIT = 13;

type DayCount = { day: string; count: number };

function dayStamp(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function readCount(now: Date): DayCount {
  try {
    const raw = localStorage.getItem(COUNT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DayCount;
      if (parsed.day === dayStamp(now) && Number.isFinite(parsed.count)) return parsed;
    }
  } catch {
    return { day: dayStamp(now), count: 0 };
  }
  return { day: dayStamp(now), count: 0 };
}

function writeCount(value: DayCount): void {
  try {
    localStorage.setItem(COUNT_KEY, JSON.stringify(value));
  } catch {
    return;
  }
}

export function isWitchingHour(now: Date): boolean {
  const hour = now.getHours();
  return hour >= WITCHING_START && hour < WITCHING_END;
}

export function commitFlourish(count: number, now: Date): string | null {
  if (count === LUCKY_COMMIT) return '✦ Thirteen today. The sigil is complete.';
  if (isWitchingHour(now)) return 'Committing in the witching hour. Bold. The repo remembers.';
  return null;
}

export function celebrateCommit(now: Date = new Date()): void {
  const next = { day: dayStamp(now), count: readCount(now).count + 1 };
  writeCount(next);
  const flourish = commitFlourish(next.count, now);
  if (flourish) toast(flourish, { duration: 5000 });
}
