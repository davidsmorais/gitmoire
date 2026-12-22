#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(scriptDir, '..');
const tauriCli = path.join(rootDir, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const isLinux = process.platform === 'linux';

const env = { ...process.env };

if (!env.TAURI_SIGNING_PRIVATE_KEY) {
  const keyFile =
    env.TAURI_SIGNING_PRIVATE_KEY_FILE ||
    path.join(os.homedir(), '.tauri', 'gitmoire.key');
  if (fs.existsSync(keyFile)) {
    env.TAURI_SIGNING_PRIVATE_KEY = fs.readFileSync(keyFile, 'utf8').trim();
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD =
      env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '';
  }
}

if (isLinux) {
  process.umask(0o022);
  env.NO_STRIP = '1';
  const patch = spawnSync('bash', [path.join(scriptDir, 'patch-linuxdeploy-gtk.sh')], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  if (patch.status !== 0) {
    console.error(
      'patch-linuxdeploy-gtk.sh failed; aborting before `tauri build` so a bad GTK plugin ' +
        'cannot fail AppImage bundling later with a cryptic `failed to run linuxdeploy`.',
    );
    process.exit(patch.status ?? 1);
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'tauri');
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const appRun = path.join(cacheDir, `AppRun-${arch}`);
  if (!fs.existsSync(appRun)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const download = spawnSync(
      'curl',
      [
        '-fsSL',
        `https://github.com/tauri-apps/binary-releases/releases/download/apprun-old/AppRun-${arch}`,
        '-o',
        appRun,
      ],
      { cwd: rootDir, stdio: 'inherit' },
    );
    if (download.status !== 0) {
      fs.rmSync(appRun, { force: true });
      console.warn(
        'warning: could not pre-seed the AppRun runtime in the tauri cache; the bundler will download it itself',
      );
    }
  }
  for (const name of [
    `AppRun-${arch}`,
    'linuxdeploy-x86_64.AppImage',
    'linuxdeploy-plugin-appimage.AppImage',
    'linuxdeploy-plugin-appimage-x86_64.AppImage',
    'linuxdeploy-plugin-appimage-aarch64.AppImage',
  ]) {
    const cached = path.join(cacheDir, name);
    try {
      fs.chmodSync(cached, fs.statSync(cached).mode | 0o555);
    } catch {
      continue;
    }
  }
}

const result = spawnSync(
  process.execPath,
  [tauriCli, 'build', ...process.argv.slice(2)],
  { cwd: rootDir, stdio: 'inherit', env },
);

const appImageDir = path.join(
  rootDir,
  'src-tauri',
  'target',
  'release',
  'bundle',
  'appimage',
);

// A local build without a signing key may still use the unsigned AppImage. In CI,
// or with a key set, a failure is real and must fail the build.
if (
  isLinux &&
  !env.CI &&
  !env.TAURI_SIGNING_PRIVATE_KEY &&
  result.status !== 0 &&
  fs.existsSync(appImageDir) &&
  fs.readdirSync(appImageDir).some((name) => name.endsWith('.AppImage'))
) {
  console.log(
    'tauri build reported an error (often updater signing without TAURI_SIGNING_PRIVATE_KEY), but AppImage bundle(s) exist:',
  );
  for (const name of fs.readdirSync(appImageDir)) {
    if (name.endsWith('.AppImage')) {
      console.log(path.join(appImageDir, name));
    }
  }
  process.exit(0);
}

process.exit(result.status ?? 1);
