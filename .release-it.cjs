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
  // This repo has no CI. Installers are built and the GitHub release is created
  // by dark-magic-studios/gitmoire-releases (build-release.yml, `pnpm run deploy`).
  github: {
    release: false,
  },
  npm: {
    publish: false,
  },
  hooks: {
    'before:init': ['pnpm typecheck'],
    'after:bump': [
      'node scripts/release-sync-versions.mjs',
      'node scripts/release-promote-changelog.mjs',
      'git add CHANGELOG.md src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock',
    ],
  },
};
