import { defineConfig } from 'vite';
// base './' makes every asset path relative, so the same build works at the
// domain root or under a GitHub Pages project path (/<repo>/).
export default defineConfig({ base: './', server: { open: false }, build: { chunkSizeWarningLimit: 2000 } });
