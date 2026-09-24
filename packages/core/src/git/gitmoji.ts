export interface GitmojiEntry {
  emoji: string;
  label: string;
}

export const GITMOJI: GitmojiEntry[] = [
  { emoji: '✨', label: 'feat' },
  { emoji: '🐛', label: 'fix' },
  { emoji: '📝', label: 'docs' },
  { emoji: '🎨', label: 'style' },
  { emoji: '♻️', label: 'refactor' },
  { emoji: '⚡', label: 'perf' },
  { emoji: '✅', label: 'test' },
  { emoji: '🔧', label: 'chore' },
  { emoji: '🚀', label: 'ci' },
  { emoji: '🔥', label: 'remove' },
  { emoji: '🚧', label: 'wip' },
  { emoji: '💚', label: 'build' },
];
