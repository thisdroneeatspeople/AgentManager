import crypto from 'node:crypto';
import { config } from './config.js';
import { store } from './store.js';

const COOKIE = 'session';
// Valid session tokens, in memory. A restart invalidates all sessions.
const tokens = new Set();

/** Read + verify the session cookie. Returns true if the request is authed. */
export function authedFromRequest(fastify, request) {
  const raw = request.cookies?.[COOKIE];
  if (!raw) return false;
  const unsigned = fastify.unsignCookie(raw);
  return !!(unsigned.valid && tokens.has(unsigned.value));
}

/** Build a preHandler bound to this instance that 401s unauthenticated requests. */
export function makeRequireAuth(fastify) {
  return async function requireAuth(request, reply) {
    if (!authedFromRequest(fastify, request)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
  };
}

export async function authPlugin(fastify) {
  const requireAuth = makeRequireAuth(fastify);

  fastify.post('/api/login', async (request, reply) => {
    const { password } = request.body || {};
    // Constant-time-ish comparison.
    const a = Buffer.from(String(password ?? ''));
    const b = Buffer.from(config.password);
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) return reply.code(401).send({ error: 'invalid password' });

    const token = crypto.randomBytes(32).toString('hex');
    tokens.add(token);
    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      signed: true,
      maxAge: 60 * 60 * 24 * 30,
    });
    return { ok: true, prefs: store.getPrefs() };
  });

  fastify.post('/api/logout', async (request, reply) => {
    const raw = request.cookies?.[COOKIE];
    if (raw) {
      const unsigned = fastify.unsignCookie(raw);
      if (unsigned.valid) tokens.delete(unsigned.value);
    }
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  fastify.get('/api/me', async (request) => {
    const authed = authedFromRequest(fastify, request);
    return { authed, prefs: authed ? store.getPrefs() : null };
  });

  fastify.get('/api/prefs', { preHandler: [requireAuth] }, async () => store.getPrefs());

  fastify.put('/api/prefs', { preHandler: [requireAuth] }, async (request) =>
    store.setPrefs(request.body || {}),
  );
}
