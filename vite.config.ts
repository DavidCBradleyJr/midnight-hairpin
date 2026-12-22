import { defineConfig } from 'vite';
import { resolve } from 'node:path';
// Relative base: the same build works at a domain root, on GitHub Pages or in a subfolder.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), wheel: resolve(import.meta.dirname, 'wheel/index.html') } },
  },
});
