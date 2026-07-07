import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One dev server / one build serves both HTML pages (overlay + settings).
// https://vitejs.dev/config
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        overlay: path.resolve(__dirname, 'src/renderer/overlay/index.html'),
        settings: path.resolve(__dirname, 'src/renderer/settings/index.html'),
      },
    },
  },
});
