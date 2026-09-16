#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'gitmoire.png');
const outDir = join(root, 'apps/desktop/src-tauri/icons');
mkdirSync(outDir, { recursive: true });

const sizes = [
  ['32x32.png', 32],
  ['64x64.png', 64],
  ['128x128.png', 128],
  ['128x128@2x.png', 256],
  ['icon.png', 1024],
  ['Square107x107Logo.png', 107],
  ['Square142x142Logo.png', 142],
  ['Square150x150Logo.png', 150],
  ['Square284x284Logo.png', 284],
  ['Square30x30Logo.png', 30],
  ['Square310x310Logo.png', 310],
  ['Square44x44Logo.png', 44],
  ['Square71x71Logo.png', 71],
  ['Square89x89Logo.png', 89],
  ['StoreLogo.png', 50],
];

for (const [name, size] of sizes) {
  await sharp(source).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(join(outDir, name));
  console.log(`generated icons/${name}`);
}

const desktopPublic = join(root, 'apps/desktop/public');
mkdirSync(desktopPublic, { recursive: true });
await sharp(source).png().toFile(join(desktopPublic, 'gitmoire.png'));
console.log('generated desktop public/gitmoire.png');

console.log('\nDone. For .icns/.ico run: pnpm --filter @darkmagicstudios/desktop exec tauri icon src-tauri/icons/icon.png');
