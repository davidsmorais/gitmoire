#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, spawnSync } from 'node:child_process';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;
const tag = `v${version}`;
const bundleRoot = path.join(
  rootDir,
  'src-tauri',
  'target',
  'release',
  'bundle',
);

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

const allowed =
  /\.(dmg|AppImage|deb|rpm|msi|exe|sig|json|tar\.gz|zip)$/i;
const files = collectFiles(bundleRoot).filter((f) => allowed.test(f));

if (files.length === 0) {
  console.error(
    `No release artifacts under ${bundleRoot}. Run pnpm release:build first.`,
  );
  process.exit(1);
}

const token = process.env.GITHUB_TOKEN?.trim();
if (!token) {
  try {
    execSync('gh auth status', { stdio: 'ignore' });
  } catch {
    console.error(
      'Set GITHUB_TOKEN or run gh auth login before uploading assets.',
    );
    process.exit(1);
  }
}

console.log(`Uploading ${files.length} file(s) to ${tag}…`);
const result = spawnSync(
  'gh',
  ['release', 'upload', tag, ...files, '--clobber'],
  {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(token ? { GITHUB_TOKEN: token } : {}),
    },
  },
);
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log('Upload complete.');
