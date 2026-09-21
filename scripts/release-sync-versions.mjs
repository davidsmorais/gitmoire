#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
).version;

const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
tauriConf.version = version;
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`);

const cargoPath = path.join(rootDir, 'src-tauri', 'Cargo.toml');
let cargo = fs.readFileSync(cargoPath, 'utf8');
const next = cargo.replace(
  /^version = "[^"]+"/m,
  `version = "${version}"`,
);
if (next === cargo) {
  console.error('Could not update version in src-tauri/Cargo.toml');
  process.exit(1);
}
fs.writeFileSync(cargoPath, next);

const lockPath = path.join(rootDir, 'src-tauri', 'Cargo.lock');
const lock = fs.readFileSync(lockPath, 'utf8');
const nextLock = lock.replace(
  /(\[\[package\]\]\nname = "gitmoire"\nversion = )"[^"]+"/,
  `$1"${version}"`,
);
if (nextLock === lock && !lock.includes(`name = "gitmoire"\nversion = "${version}"`)) {
  console.error('Could not update gitmoire version in src-tauri/Cargo.lock');
  process.exit(1);
}
fs.writeFileSync(lockPath, nextLock);

console.log(`Synced app version ${version} → tauri.conf.json, Cargo.toml, Cargo.lock`);
