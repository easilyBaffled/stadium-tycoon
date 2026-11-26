import { defineConfig } from 'vite';
// The artifact host only allows fonts as data: URIs, so the font gets inlined into the CSS.
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.glb'],
  build: {
    outDir: 'dist',
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf)$/.test(file) ? true : undefined),
    chunkSizeWarningLimit: 1200,
  },
});
