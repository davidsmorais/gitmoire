export const SUMMON_SHORTCUT_NONE = '';

export const SUMMON_SHORTCUT_CHOICES: string[] = [
  SUMMON_SHORTCUT_NONE,
  'alt+shift+1',
  'alt+shift+2',
  'alt+shift+3',
  'alt+shift+4',
  'alt+shift+5',
  'alt+shift+6',
  'alt+shift+7',
  'alt+shift+8',
  'alt+shift+9',
];

export function sanitizeSummonShortcut(value: unknown): string {
  if (typeof value !== 'string') return SUMMON_SHORTCUT_NONE;
  const clean = value.trim().toLowerCase();
  if (/^alt\+shift\+[1-9]$/.test(clean)) return clean;
  const migrated = clean.replace(/^ctrl\+shift\+/, 'alt+shift+');
  if (/^alt\+shift\+[1-9]$/.test(migrated)) return migrated;
  return SUMMON_SHORTCUT_NONE;
}

export function summonShortcutLabel(combo: string): string {
  if (!combo) return 'None';
  const digit = /^alt\+shift\+([1-9])$/.exec(combo);
  return digit ? `Alt+Shift+${digit[1]}` : combo;
}

export function matchesSummonShortcut(event: KeyboardEvent, combo: string): boolean {
  const digit = /^alt\+shift\+([1-9])$/.exec(combo);
  if (!digit) return false;
  const n = digit[1];
  return (
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    (event.code === `Digit${n}` || event.code === `Numpad${n}`)
  );
}
