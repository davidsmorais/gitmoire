import { describe, expect, it } from 'vitest';
import {
  commandPreview,
  detectScripts,
  packageManagerFor,
  parseJustfileTargets,
  parseMakefileTargets,
  parseRakefileTasks,
  scriptCommandForFile,
} from '@/features/scripts/detect';

describe('repo script detection', () => {
  it('detects the package manager from lockfiles', () => {
    expect(packageManagerFor(['pnpm-lock.yaml'])).toBe('pnpm');
    expect(packageManagerFor(['yarn.lock'])).toBe('yarn');
    expect(packageManagerFor(['bun.lockb'])).toBe('bun');
    expect(packageManagerFor(['package-lock.json'])).toBe('npm');
    expect(packageManagerFor([], '{"packageManager":"pnpm@10.0.0"}')).toBe('pnpm');
    expect(packageManagerFor([])).toBe('npm');
  });

  it('turns package.json scripts into package-manager runs', () => {
    const scripts = detectScripts(
      ['package.json', 'pnpm-lock.yaml'],
      { 'package.json': '{"scripts":{"dev":"vite","test":"vitest run"}}' },
      { isWindows: false },
    );
    expect(scripts).toEqual([
      expect.objectContaining({ label: 'dev', group: 'pnpm', program: 'pnpm', args: ['run', 'dev'], detail: 'vite' }),
      expect.objectContaining({ label: 'test', group: 'pnpm', program: 'pnpm', args: ['run', 'test'] }),
    ]);
  });

  it('detects composer and deno tasks', () => {
    const scripts = detectScripts(
      ['composer.json', 'deno.jsonc'],
      {
        'composer.json': '{"scripts":{"test":["phpunit"],"serve":"php -S localhost:8000"}}',
        'deno.jsonc': '{\n// demo tasks\n"tasks": {\n"dev": "deno run main.ts",\n},\n}',
      },
      { isWindows: false },
    );
    expect(scripts.map((s) => [s.group, s.label, s.program, s.args])).toEqual([
      ['composer', 'test', 'composer', ['run-script', 'test']],
      ['composer', 'serve', 'composer', ['run-script', 'serve']],
      ['deno', 'dev', 'deno', ['task', 'dev']],
    ]);
  });

  it('parses make, just and rake targets', () => {
    expect(parseMakefileTargets('.PHONY: build\nFOO := bar\nbuild: deps\ntest::\n%.o: %.c\n')).toEqual([
      'build',
      'test',
    ]);
    expect(parseJustfileTargets('set dotenv-load\nx := "1"\nbuild:\ntest +args: build\n  echo hi\n')).toEqual([
      'build',
      'test',
    ]);
    expect(parseRakefileTasks('task :default\ntask "db:migrate"\ntask seed: [:setup]\n')).toEqual([
      'default',
      'db:migrate',
      'seed',
    ]);
  });

  it('maps script files to interpreter programs per platform', () => {
    expect(scriptCommandForFile('scripts/build.sh', true, true)).toEqual({
      program: 'bash',
      args: ['scripts/build.sh'],
    });
    expect(scriptCommandForFile('scripts/setup.py', false, true)).toEqual({
      program: 'python3',
      args: ['scripts/setup.py'],
    });
    expect(scriptCommandForFile('scripts/setup.py', true, true)).toEqual({
      program: 'python',
      args: ['scripts/setup.py'],
    });
    expect(scriptCommandForFile('scripts/check.rb', false, true)).toEqual({
      program: 'ruby',
      args: ['scripts/check.rb'],
    });
    expect(scriptCommandForFile('scripts/run.bat', false, true)).toBeNull();
    expect(scriptCommandForFile('scripts/run.bat', true, true)).toEqual({
      program: 'cmd',
      args: ['/c', 'scripts/run.bat'],
    });
    expect(scriptCommandForFile('scripts/tool', false, true)).toEqual({ program: './scripts/tool', args: [] });
    expect(scriptCommandForFile('scripts/tool', true, true)).toBeNull();
    expect(scriptCommandForFile('README.md', false, true)).toBeNull();
  });

  it('collects scripts/ files and root scripts but not config files', () => {
    const scripts = detectScripts(
      ['deploy.sh', 'vite.config.ts', 'scripts/build.sh', 'scripts/setup.py', 'scripts/notes.txt', 'src/index.ts'],
      {},
      { isWindows: false },
    );
    expect(scripts.map((s) => s.invocation)).toEqual([
      'bash scripts/build.sh',
      'python3 scripts/setup.py',
      'bash deploy.sh',
    ]);
    expect(scripts.map((s) => s.group)).toEqual(['scripts/', 'scripts/', 'Root scripts']);
  });

  it('previews commands with quoted args', () => {
    expect(commandPreview('bash', ['scripts/my tool.sh'])).toBe('bash "scripts/my tool.sh"');
    expect(commandPreview('make', ['test'])).toBe('make test');
  });

  it('returns nothing for a repo without manifests or script files', () => {
    expect(detectScripts(['README.md', 'src/main.ts'], {}, { isWindows: false })).toEqual([]);
    expect(
      detectScripts(['package.json'], { 'package.json': 'not json' }, { isWindows: false }),
    ).toEqual([]);
  });
});
