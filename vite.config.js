import { defineConfig } from 'vite';

// GitHub Pages serves this project below /gx-studio/, not at the domain root.
// Keep local development on / while emitting absolute, correctly rooted URLs in CI.
const base = process.env.GITHUB_ACTIONS === 'true' ? '/gx-studio/' : '/';

export default defineConfig({
  base,
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0
  },
  worker: {
    format: 'es'
  }
});
