import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// The frontend lives in web/ and builds to dist/ at the package root. server.mjs
// serves that built output (and injects window.__CONFIG__ into index.html), so the
// published package ships the compiled assets and end users never run a build.
export default defineConfig({
  root: 'web',
  plugins: [preact()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
