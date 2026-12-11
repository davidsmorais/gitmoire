import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const iconsDir = join(here, '..', 'mods', 'gitmoire-graph', 'icons');
const avatarsDir = join(iconsDir, 'avatars');
mkdirSync(avatarsDir, { recursive: true });

const logoMatch = readFileSync(join(repo, 'packages', 'design-system', 'src', 'components', 'Logo.tsx'), 'utf8')
  .match(/GITMOIRE_PATH = "([^"]+)"/);
if (!logoMatch) throw new Error('GITMOIRE_PATH not found in Logo.tsx');
writeFileSync(
  join(iconsDir, 'gitmoire.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path d="${logoMatch[1]}" fill="currentColor" fill-rule="evenodd"/></svg>\n`,
);
console.log('wrote icons/gitmoire.svg');

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const { WizardAvatar, randomWizardAvatar, seededRng, seededWizardAvatar } = await import(
  pathToFileURL(join(repo, 'packages', 'dark-magic-avatars', 'dist', 'index.js')).href
);

// Per-client wizards exactly as gitmoire resolves them (agentStyle.ts):
// seededWizardAvatar(agentId, styleColor) with the known-agent palette.
const CLIENTS = {
  claude: '#D97757',
  codex: '#10A37F',
  gemini: '#4796E3',
  opencode: '#8C15F9',
  antigravity: '#EC4899',
  cursor: '#3B82F6',
};
const clientsDir = join(iconsDir, 'clients');
mkdirSync(clientsDir, { recursive: true });
for (const [id, color] of Object.entries(CLIENTS)) {
  const avatar = seededWizardAvatar(id, color);
  const markup = renderToStaticMarkup(React.createElement(WizardAvatar, { avatar, size: 64 }));
  writeFileSync(join(clientsDir, `${id}.svg`), `${markup}\n`);
}
console.log(`wrote ${Object.keys(CLIENTS).length} per-client wizards into icons/clients/`);

const COUNT = 16;
for (let i = 0; i < COUNT; i++) {
  // Varied colours (not seededWizardAvatar's skin tones) so wizards read at 20px.
  const avatar = randomWizardAvatar(seededRng(`gitmoire-author-${i}`));
  const markup = renderToStaticMarkup(React.createElement(WizardAvatar, { avatar, size: 64 }));
  writeFileSync(join(avatarsDir, `w${i}.svg`), `${markup}\n`);
}
console.log(`wrote ${COUNT} wizard avatars into icons/avatars/`);

// Author identicons for the graph nodes: mirrored 5x5 tiles, hue from the
// same seeded rng, so an author keeps the same "photo" everywhere.
const identsDir = join(iconsDir, 'idents');
mkdirSync(identsDir, { recursive: true });
const IDEMP_COUNT = 32;
for (let i = 0; i < IDEMP_COUNT; i++) {
  const rng = seededRng(`gitmoire-ident-${i}`);
  const hue = Math.floor(rng() * 360);
  const cells = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if (rng() < 0.5) cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`, `<rect x="${4 - x}" y="${y}" width="1" height="1"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 5"><rect width="5" height="5" fill="hsl(${hue} 45% 38%)"/><g fill="hsl(${hue} 70% 72%)">${cells.join('')}</g></svg>\n`;
  writeFileSync(join(identsDir, `i${i}.svg`), svg);
}
console.log(`wrote ${IDEMP_COUNT} author identicons into icons/idents/`);
