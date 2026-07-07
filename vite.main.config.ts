import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // koffi ships prebuilt .node binaries resolved relative to its package
      // directory — it must stay a real node_modules dependency, not be bundled.
      // ws (transitive dep of @deepgram/sdk) lazily requires the optional native
      // modules bufferutil/utf-8-validate inside try/catch; bundling hoists those
      // requires and crashes at load, so all three stay external too.
      external: ['koffi', 'ws', 'bufferutil', 'utf-8-validate', 'uiohook-napi'],
    },
  },
});
