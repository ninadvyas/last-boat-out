import { defineConfig } from 'vite';

// three's WebGPU/TSL entry points use top-level await, so we need an esnext
// target for both the dev optimizer and the production build.
export default defineConfig({
  server: { port: 5174, strictPort: true },
  build: { target: 'esnext' },
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
});
