import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One dev server / one build serves all three HTML pages (overlay + settings + wizard).
// https://vitejs.dev/config
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        overlay: path.resolve(__dirname, 'src/renderer/overlay/index.html'),
        settings: path.resolve(__dirname, 'src/renderer/settings/index.html'),
        wizard: path.resolve(__dirname, 'src/renderer/wizard/index.html'),
      },
    },
  },
});
