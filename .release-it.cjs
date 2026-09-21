module.exports = {
  git: {
    commitMessage: 'chore: release v${version}',
    tagName: 'v${version}',
    tagAnnotation: 'Release v${version}',
    requireCleanWorkingDir: true,
    requireUpstream: true,
    push: true,
    pushArgs: ['--follow-tags'],
    addUntrackedFiles: false,
  },
  github: {
    release: true,
    draft: true,
    releaseName: 'gitmoire v${version}',
    autoGenerate: false,
    releaseNotes: ({ version }) => {
      const fs = require('node:fs');
      const text = fs.readFileSync('CHANGELOG.md', 'utf8');
      const escaped = version.replace(/\./g, '\\.');
      const re = new RegExp(
        `## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`,
      );
      const match = text.match(re);
      if (!match) {
        return `See [CHANGELOG.md](CHANGELOG.md) for v${version}.`;
      }
      return match[1].trim();
    },
  },
  npm: {
    publish: false,
  },
  hooks: {
    'before:init': ['pnpm typecheck'],
    'after:bump': [
      'node scripts/release-sync-versions.mjs',
      'node scripts/release-promote-changelog.mjs',
      'git add CHANGELOG.md src-tauri/tauri.conf.json src-tauri/Cargo.toml',
    ],
  },
};
