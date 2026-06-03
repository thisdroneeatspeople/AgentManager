import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// WEB_HOST controls the dev-server bind address (inherited through `npm run dev`):
//   unset        -> localhost only (default, safest)
//   WEB_HOST=true -> 0.0.0.0 (all interfaces; reachable over your VPN/LAN)
//   WEB_HOST=10.x.y.z -> bind that specific interface
const webHost = process.env.WEB_HOST;

// The backend port lives in the root .env (read by the server via --env-file).
// Read the same file here so the dev proxy always targets the right port.
const rootDir = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, ''); // '' = load all vars, not just VITE_*
  const apiPort = process.env.PORT || env.PORT || '3001';

  return {
    plugins: [svelte()],
    server: {
      host: webHost === 'true' ? true : webHost || false,
      proxy: {
        '/api': { target: `http://localhost:${apiPort}`, changeOrigin: true },
        '/ws': { target: `ws://localhost:${apiPort}`, ws: true, changeOrigin: true },
      },
    },
  };
});
