import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dataDir = fileURLToPath(new URL('../data/', import.meta.url));

export const config = {
  // BIND_HOST, not HOST: many environments export HOST to the machine's own IP
  // (e.g. cloud-init), which would override --env-file and bind a single
  // interface, breaking loopback (and the dev proxy).
  host: process.env.BIND_HOST || '127.0.0.1',
  port: Number(process.env.PORT) || 3001,
  password: process.env.AUTH_PASSWORD || 'changeme',
  // A random secret means sessions don't survive a restart; set SESSION_SECRET
  // in .env for stable sessions.
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  dataDir: process.env.DATA_DIR || dataDir,
};

if (config.password === 'changeme') {
  console.warn('[config] AUTH_PASSWORD is the default "changeme" — set it in .env');
}
