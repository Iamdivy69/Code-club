import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
const env = loadEnv(mode, '.', 'CODECLUB_');
const proxy = { '/api': env.CODECLUB_API_PROXY || 'http://127.0.0.1:5010' };
return {
  plugins: [react()],
  server: { host: '127.0.0.1', port: 3010, strictPort: true, proxy },
  build: { rollupOptions: { output: { manualChunks(id) {
    if (id.includes('/node_modules/monaco-editor/')) return 'monaco';
  } } } },
  preview: { host: '127.0.0.1', port: 3010, strictPort: true, proxy },
};
});
