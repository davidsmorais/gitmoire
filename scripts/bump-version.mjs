#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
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
      // Update package.json
      packageJson.version = version;
      fs.writeFileSync(files.packageJson, JSON.stringify(packageJson, null, 2) + '\n');
      console.log(`✓ Updated package.json to version ${version}`);

      // Update tauri.conf.json
      const tauriConf = JSON.parse(fs.readFileSync(files.tauriConf, 'utf-8'));
      tauriConf.version = version;
      fs.writeFileSync(files.tauriConf, JSON.stringify(tauriConf, null, 2) + '\n');
      console.log(`✓ Updated src-tauri/tauri.conf.json to version ${version}`);

      console.log('\nVersion bump complete. Next steps:');
      console.log(`  git add -A`);
      console.log(`  git commit -m "chore(release): bump version to ${version}"`);
      console.log(`  git tag v${version}`);
    } catch (error) {
      console.error('Error updating version:', error.message);
      process.exit(1);
    }
  }
);
