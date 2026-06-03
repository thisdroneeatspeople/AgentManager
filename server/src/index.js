import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyWebsocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { authPlugin } from './auth.js';
import { projectsPlugin } from './projects.js';
import { gitPlugin } from './git.js';
import { sessionsPlugin, sessionManager } from './sessions.js';
import { wsPlugin } from './ws.js';

const fastify = Fastify({ logger: true });

await fastify.register(fastifyCookie, { secret: config.sessionSecret });
await fastify.register(fastifyWebsocket);

await fastify.register(authPlugin);
await fastify.register(projectsPlugin);
await fastify.register(gitPlugin);
await fastify.register(sessionsPlugin);
await fastify.register(wsPlugin);

// In production (after `npm run build`), serve the built SPA and fall back to
// index.html for client-side routes. In dev, Vite serves the SPA instead.
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
if (fs.existsSync(webDist)) {
  await fastify.register(fastifyStatic, { root: webDist });
  fastify.setNotFoundHandler((request, reply) => {
    const url = request.raw.url || '';
    if (url.startsWith('/api') || url.startsWith('/ws')) {
      return reply.code(404).send({ error: 'not found' });
    }
    return reply.sendFile('index.html');
  });
}

// Re-adopt tmux-backed shells that survived our last shutdown.
await sessionManager.init();

try {
  await fastify.listen({ host: config.host, port: config.port });
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
