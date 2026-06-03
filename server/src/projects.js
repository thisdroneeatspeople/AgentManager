import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { store } from './store.js';
import { makeRequireAuth } from './auth.js';
import { sessionManager } from './sessions.js';

function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export async function projectsPlugin(fastify) {
  const requireAuth = makeRequireAuth(fastify);
  const auth = { preHandler: [requireAuth] };

  fastify.get('/api/projects', auth, async () => store.getProjects());

  fastify.post('/api/projects', auth, async (request, reply) => {
    const { name, path: dir } = request.body || {};
    if (!name || !dir) {
      return reply.code(400).send({ error: 'name and path are required' });
    }
    const abs = path.resolve(expandHome(String(dir)));
    let stat;
    try {
      stat = fs.statSync(abs);
    } catch {
      return reply.code(400).send({ error: `path does not exist: ${abs}` });
    }
    if (!stat.isDirectory()) {
      return reply.code(400).send({ error: 'path is not a directory' });
    }
    return store.addProject({ id: crypto.randomUUID(), name: String(name), path: abs });
  });

  fastify.delete('/api/projects/:id', auth, async (request) => {
    // Close the project's shells too — otherwise their tmux sessions would
    // keep running (and persisting) forever.
    await sessionManager.killForProject(request.params.id);
    store.removeProject(request.params.id);
    return { ok: true };
  });
}
