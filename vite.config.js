import { defineConfig } from 'vite';

// Project Pages are hosted under /gx-studio/ rather than the domain root.
// Keep local development at / and generate explicit project paths in CI.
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
