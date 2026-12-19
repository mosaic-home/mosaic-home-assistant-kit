import { defineConfig } from 'vite';

// The engine bundle: every widget's logic in one classic script for Android's JavaScript engine, which has
// no modules and no DOM. It sets globalThis.MosaicWidgets (src/engine.ts).
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2020',
    minify: true,
    lib: {
      entry: 'src/engine.ts',
      formats: ['iife'],
      name: 'MosaicWidgetsEngine',
      fileName: () => 'engine.js',
    },
  },
});
