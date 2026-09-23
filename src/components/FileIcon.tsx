import {
  Braces,
  CodeXml,
  Container,
  Database,
  FileArchive,
  FileAudio,
  FileCode,
  FileCode2,
  FileCog,
  FileImage,
  FileJson,
  FileLock2,
  FileTerminal,
  FileText,
  FileType2,
  FileVideo2,
  Gem,
  Github,
  KeyRound,
  BookOpen,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

type IconSpec = { Icon: LucideIcon; tone: string };

const EXT_ICONS: Record<string, IconSpec> = {
  ts: { Icon: FileCode2, tone: 'text-primary' },
  tsx: { Icon: FileCode2, tone: 'text-primary' },
  mts: { Icon: FileCode2, tone: 'text-primary' },
  cts: { Icon: FileCode2, tone: 'text-primary' },
  js: { Icon: FileCode, tone: 'text-info' },
  jsx: { Icon: FileCode, tone: 'text-info' },
  mjs: { Icon: FileCode, tone: 'text-info' },
  cjs: { Icon: FileCode, tone: 'text-info' },
  json: { Icon: FileJson, tone: 'text-success' },
  jsonc: { Icon: FileJson, tone: 'text-success' },
  json5: { Icon: FileJson, tone: 'text-success' },
  rb: { Icon: Gem, tone: 'text-danger' },
  erb: { Icon: Gem, tone: 'text-danger' },
  gemspec: { Icon: Gem, tone: 'text-danger' },
  py: { Icon: Braces, tone: 'text-success' },
  pyi: { Icon: Braces, tone: 'text-success' },
  rs: { Icon: FileCog, tone: 'text-danger' },
  go: { Icon: FileCode2, tone: 'text-info' },
  java: { Icon: FileCode2, tone: 'text-danger' },
  kt: { Icon: FileCode2, tone: 'text-primary' },
  kts: { Icon: FileCode2, tone: 'text-primary' },
  cs: { Icon: FileCode2, tone: 'text-primary' },
  c: { Icon: FileCode, tone: 'text-muted' },
  h: { Icon: FileCode, tone: 'text-muted' },
  cpp: { Icon: FileCode, tone: 'text-info' },
  hpp: { Icon: FileCode, tone: 'text-info' },
  cc: { Icon: FileCode, tone: 'text-info' },
  swift: { Icon: FileCode2, tone: 'text-danger' },
  php: { Icon: FileCode, tone: 'text-primary' },
  css: { Icon: Palette, tone: 'text-info' },
  scss: { Icon: Palette, tone: 'text-info' },
  less: { Icon: Palette, tone: 'text-info' },
  html: { Icon: CodeXml, tone: 'text-danger' },
  htm: { Icon: CodeXml, tone: 'text-danger' },
  xml: { Icon: CodeXml, tone: 'text-info' },
  vue: { Icon: CodeXml, tone: 'text-success' },
  svelte: { Icon: CodeXml, tone: 'text-danger' },
  astro: { Icon: CodeXml, tone: 'text-primary' },
  md: { Icon: BookOpen, tone: 'text-muted' },
  markdown: { Icon: BookOpen, tone: 'text-muted' },
  mdx: { Icon: BookOpen, tone: 'text-muted' },
  sh: { Icon: FileTerminal, tone: 'text-success' },
  bash: { Icon: FileTerminal, tone: 'text-success' },
  zsh: { Icon: FileTerminal, tone: 'text-success' },
  fish: { Icon: FileTerminal, tone: 'text-success' },
  ps1: { Icon: FileTerminal, tone: 'text-info' },
  yml: { Icon: FileCog, tone: 'text-faint' },
  yaml: { Icon: FileCog, tone: 'text-faint' },
  toml: { Icon: FileCog, tone: 'text-faint' },
  ini: { Icon: FileCog, tone: 'text-faint' },
  sql: { Icon: Database, tone: 'text-info' },
  db: { Icon: Database, tone: 'text-info' },
  sqlite: { Icon: Database, tone: 'text-info' },
  png: { Icon: FileImage, tone: 'text-primary' },
  jpg: { Icon: FileImage, tone: 'text-primary' },
  jpeg: { Icon: FileImage, tone: 'text-primary' },
  gif: { Icon: FileImage, tone: 'text-primary' },
  webp: { Icon: FileImage, tone: 'text-primary' },
  ico: { Icon: FileImage, tone: 'text-primary' },
  mp3: { Icon: FileAudio, tone: 'text-primary' },
  wav: { Icon: FileAudio, tone: 'text-primary' },
  ogg: { Icon: FileAudio, tone: 'text-primary' },
  mp4: { Icon: FileVideo2, tone: 'text-primary' },
  mov: { Icon: FileVideo2, tone: 'text-primary' },
  webm: { Icon: FileVideo2, tone: 'text-primary' },
  zip: { Icon: FileArchive, tone: 'text-muted' },
  tar: { Icon: FileArchive, tone: 'text-muted' },
  gz: { Icon: FileArchive, tone: 'text-muted' },
  ttf: { Icon: FileType2, tone: 'text-muted' },
  woff: { Icon: FileType2, tone: 'text-muted' },
  woff2: { Icon: FileType2, tone: 'text-muted' },
  pdf: { Icon: FileText, tone: 'text-danger' },
  lock: { Icon: FileLock2, tone: 'text-faint' },
  env: { Icon: KeyRound, tone: 'text-success' },
};

const FALLBACK: IconSpec = { Icon: FileText, tone: 'text-faint' };

function specForPath(path: string): IconSpec {
  const normalized = path.replace(/\\/g, '/');
  const base = normalized.split('/').pop()?.toLowerCase() ?? '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base === 'containerfile') {
    return { Icon: Container, tone: 'text-info' };
  }
  if (base === 'makefile' || base === 'cmakelists.txt') {
    return { Icon: FileCog, tone: 'text-muted' };
  }
  if (
    base === '.gitignore' ||
    base === '.gitattributes' ||
    base === '.gitmodules' ||
    base === '.gitkeep'
  ) {
    return { Icon: Github, tone: 'text-faint' };
  }
  if (base === 'gemfile' || base === 'rakefile') {
    return { Icon: Gem, tone: 'text-danger' };
  }
  if (base.startsWith('.env')) {
    return { Icon: KeyRound, tone: 'text-success' };
  }
  if (
    base === 'package-lock.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'cargo.lock' ||
    base === 'gemfile.lock' ||
    base === 'poetry.lock'
  ) {
    return { Icon: FileLock2, tone: 'text-faint' };
  }
  const ext = base.includes('.') ? (base.split('.').pop() ?? '') : '';
  return EXT_ICONS[ext] ?? FALLBACK;
}

export function FileIcon({ path, className }: { path: string; className?: string }) {
  const { Icon, tone } = specForPath(path);
  return <Icon className={cn('size-3 shrink-0', tone, className)} aria-hidden="true" />;
}
