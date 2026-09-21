#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import readline from 'readline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

// Files to update
const files = {
  packageJson: path.join(rootDir, 'package.json'),
  tauriConf: path.join(rootDir, 'src-tauri', 'tauri.conf.json'),
};

// Read current version from package.json
const packageJson = JSON.parse(fs.readFileSync(files.packageJson, 'utf-8'));
const currentVersion = packageJson.version;

// Create readline interface for prompting
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.question(
  `Current version: ${currentVersion}\nNew version: `,
  (newVersion) => {
    rl.close();

    if (!newVersion.trim()) {
      console.error('Version cannot be empty');
      process.exit(1);
    }

    const version = newVersion.trim();

    try {
      // Run pnpm version to update package.json and create git tag/commit
      console.log(`\nRunning pnpm version ${version}...`);
      execSync(`pnpm version ${version}`, { cwd: rootDir, stdio: 'inherit' });
      console.log(`✓ pnpm version created commit and tag`);

      // Update tauri.conf.json
      const tauriConf = JSON.parse(fs.readFileSync(files.tauriConf, 'utf-8'));
      tauriConf.version = version;
      fs.writeFileSync(files.tauriConf, JSON.stringify(tauriConf, null, 2) + '\n');
      console.log(`✓ Updated src-tauri/tauri.conf.json to version ${version}`);

      // Commit tauri.conf.json changes
      execSync('git add src-tauri/tauri.conf.json', { cwd: rootDir, stdio: 'inherit' });
      execSync(`git commit --amend --no-edit`, { cwd: rootDir, stdio: 'inherit' });
      console.log(`✓ Amended commit to include tauri.conf.json`);

      // Push commits and tags
      console.log(`\nPushing commits and tags...`);
      execSync('git push', { cwd: rootDir, stdio: 'inherit' });
      execSync('git push --tags', { cwd: rootDir, stdio: 'inherit' });
      console.log(`✓ Pushed commits and tags to remote`);

      console.log('\n✅ Version bump complete!');
    } catch (error) {
      console.error('Error updating version:', error.message);
      process.exit(1);
    }
  }
);
