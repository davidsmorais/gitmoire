#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tauriCli = path.join(rootDir, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const args = process.argv.slice(2);

if (args[0] === 'build') {
  const result = spawnSync(
    process.execPath,
    [path.join(rootDir, 'scripts', 'tauri-build.mjs'), ...args.slice(1)],
    { cwd: rootDir, stdio: 'inherit' },
  );
  process.exit(result.status ?? 1);
}

const result = spawnSync(process.execPath, [tauriCli, ...args], {
  cwd: rootDir,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
