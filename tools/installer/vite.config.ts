import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: true,
    target: 'node22',
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./pack.ts', import.meta.url)),
      output: {
        format: 'es',
        entryFileNames: 'pack.mjs',
      },
    },
  },
});
