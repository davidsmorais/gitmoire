#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;
const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const text = fs.readFileSync(changelogPath, 'utf8');

const marker = '## [Unreleased]';
const start = text.indexOf(marker);
if (start === -1) {
  console.error('CHANGELOG.md: missing ## [Unreleased] section');
  process.exit(1);
}

const bodyStart = text.indexOf('\n', start) + 1;
const nextHeading = text.indexOf('\n## [', bodyStart);
const unreleasedBody = (
  nextHeading === -1 ? text.slice(bodyStart) : text.slice(bodyStart, nextHeading)
).trim();

if (!unreleasedBody) {
  console.error(
    'CHANGELOG.md: [Unreleased] is empty — add release notes before releasing',
  );
  process.exit(1);
}

const date = new Date().toISOString().slice(0, 10);
const newSection = `## [${version}] — ${date}\n\n${unreleasedBody}\n`;
const tail = nextHeading === -1 ? '' : text.slice(nextHeading + 1);
const next = `${text.slice(0, bodyStart)}\n\n${newSection}${tail}`;

fs.writeFileSync(changelogPath, next);
console.log(`Promoted [Unreleased] → [${version}] in CHANGELOG.md`);
