#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = (
  process.argv[2] ??
  JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version
).replace(/^v/, '');

const text = fs.readFileSync(path.join(rootDir, 'CHANGELOG.md'), 'utf8');
const escaped = version.replace(/\./g, '\\.');
const match = text.match(
  new RegExp(`## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`),
);

process.stdout.write(
  match
    ? `${match[1].trim()}\n`
    : `See [CHANGELOG.md](CHANGELOG.md) for v${version}.\n`,
);
