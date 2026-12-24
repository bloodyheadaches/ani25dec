import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// GitHub Pages serves the site from https://<user>.github.io/<repo>/
// Set REPO_NAME at build time (the deploy workflow does this automatically
// from the repository name). Locally it falls back to '/' for `npm run dev`.
const repoName = process.env.REPO_NAME ?? '';
const base = process.env.GITHUB_ACTIONS ? `/${repoName}/` : '/';

export default defineConfig({
  base,
  plugins: [svelte()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0, // keep photos as real files, never base64-inlined
    chunkSizeWarningLimit: 1200
  },
  server: {
    port: 5173
  }
});
