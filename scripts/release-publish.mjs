#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;
const tag = `v${version}`;

execSync(`gh release edit ${JSON.stringify(tag)} --draft=false`, {
  cwd: rootDir,
  stdio: 'inherit',
});

console.log(`Published GitHub release ${tag}.`);
