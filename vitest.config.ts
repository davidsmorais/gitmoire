import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@darkmagicstudios/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@davidsmorais/dark-magic-avatars': path.resolve(__dirname, 'packages/dark-magic-avatars/src/index.ts'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup/vitest.ts'],
  },
});
