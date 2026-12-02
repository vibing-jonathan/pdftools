import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works under GitHub Pages' /<repo>/ subpath.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
