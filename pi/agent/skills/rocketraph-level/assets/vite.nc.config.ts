// Scratch dev config for offline captures of a ?level= level: same as the repo config,
// but the WebSocket proxy points at a dead port so the client falls back to offline mode
// and keeps the URL level instead of receiving the live server's rotation.
import { mergeConfig } from 'vite';
import base from '../../../vite.config';

export default mergeConfig(base, {
  cacheDir: '.pi/scratch/e2e/.vite-nc',
  server: {
    proxy: {
      '/ws': { target: 'http://127.0.0.1:9', ws: true },
      '/api/rooms': { target: 'http://127.0.0.1:9' },
    },
  },
});
