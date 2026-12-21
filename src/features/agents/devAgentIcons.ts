import {
  ClaudeCode,
  CodexIcon,
  CursorIcon,
  GoogleAntigravityIcon,
  GoogleGeminiIcon,
  MistralAiIcon,
  OpencodeIcon,
  type Icon,
} from '@dev.icons/react';

export const BUILTIN_DEVICONS: Record<string, Icon> = {
  claude: ClaudeCode,
  codex: CodexIcon,
  gemini: GoogleGeminiIcon,
  opencode: OpencodeIcon,
  antigravity: GoogleAntigravityIcon,
  cursor: CursorIcon,
  vibe: MistralAiIcon,
};

export function devIconFor(id: string | null | undefined): Icon | undefined {
  return id ? BUILTIN_DEVICONS[id] : undefined;
}

export function devIconName(icon: string | null | undefined): string | undefined {
  if (!icon?.startsWith('devicon:')) return undefined;
  const name = icon.slice('devicon:'.length);
  return name && BUILTIN_DEVICONS[name] ? name : undefined;
}
