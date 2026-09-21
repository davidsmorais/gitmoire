#!/usr/bin/env node
import { execSync, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
let token = process.env.GITHUB_TOKEN?.trim();
if (!token) {
  try {
    token = execSync('gh auth token', { encoding: 'utf8' }).trim();
  } catch {
    console.error(
      'Set GITHUB_TOKEN or run gh auth login so release-it can create the GitHub release.',
    );
    process.exit(1);
  }
}

const result = spawnSync('pnpm', ['exec', 'release-it', ...args], {
  stdio: 'inherit',
  env: { ...process.env, GITHUB_TOKEN: token },
});

process.exit(result.status ?? 1);
