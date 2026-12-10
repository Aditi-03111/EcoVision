import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const { ECOVISION_TLS_CERT, ECOVISION_TLS_KEY } = process.env;
if (Boolean(ECOVISION_TLS_CERT) !== Boolean(ECOVISION_TLS_KEY)) {
  throw new Error('Set both ECOVISION_TLS_CERT and ECOVISION_TLS_KEY to enable HTTPS.');
}
const https = ECOVISION_TLS_CERT ? {
  cert: readFileSync(ECOVISION_TLS_CERT),
  key: readFileSync(ECOVISION_TLS_KEY)
} : undefined;

export default defineConfig({
  root: 'frontend',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    https,
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/uploads': 'http://127.0.0.1:4000',
      '/sample_images': 'http://127.0.0.1:4000',
      '/sample_videos': 'http://127.0.0.1:4000'
    }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true
  }
});
