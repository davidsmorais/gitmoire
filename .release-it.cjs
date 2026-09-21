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
  // The tag push triggers .github/workflows/release.yml, which is the only
  // thing that creates the GitHub release (notes + assets). Creating it here
  // too raced the workflow and left two draft releases for one tag.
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
