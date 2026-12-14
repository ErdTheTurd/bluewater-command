import { defineConfig } from 'vite';

export default defineConfig({
  base: '/bluewater-command/',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
