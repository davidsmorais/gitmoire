import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@darkmagicstudios/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@davidsmorais/dark-magic-avatars': path.resolve(__dirname, 'packages/dark-magic-avatars/src/index.ts'),
      '@darkmagicstudios/design-system': path.resolve(__dirname, 'packages/design-system/src/index.ts'),
    },
  },
  server: {
    port: 1420,
    strictPort: true,
  },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
