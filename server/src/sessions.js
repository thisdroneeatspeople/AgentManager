import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as pty from 'node-pty';
import { store } from './store.js';
import { makeRequireAuth } from './auth.js';

const pexec = promisify(execFile);

// How much raw output to retain per session so late-joining clients can be
// brought up to the current screen state. Generous enough to cover a full
// alt-screen TUI repaint.
const SCROLLBACK_CAP = 512 * 1024;

const DEFAULT_SHELL = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : 'bash');

// All AgentManager shells live in a private tmux server on this socket. The
// tmux server outlives this Node process, so shells survive AgentManager
// restarts, and the dedicated socket keeps us out of the user's own tmux.
const TMUX_SOCKET = 'agentmanager';
const TMUX_CONF = fileURLToPath(new URL('../tmux.conf', import.meta.url));
const MAX_REATTACHES = 5;

let tmuxEnabled = false;

function tmuxExec(args) {
  return pexec('tmux', ['-L', TMUX_SOCKET, ...args], { timeout: 5000 });
}

async function tmuxHasSession(name) {
  try {
    await tmuxExec(['has-session', '-t', `=${name}`]); // '=' = exact match, not prefix
    return true;
  } catch {
    return false;
  }
}

// tmux session names: like agent-deck, squash anything exotic to '-'.
function sanitizeName(name) {
  return name.replace(/[^a-zA-Z0-9-]+/g, '-');
}

// Terminal *query* sequences the host emits to probe the terminal (Device
// Attributes, cursor-position report, etc.). These are fine live — the querying
// program consumes the matching response — but when replayed from scrollback to
// a freshly-attached xterm, that xterm answers a query nobody is waiting for and
// injects the response (e.g. "\x1b[>0;276;0c") into the shell as stray input,
// which surfaces as literal "0;276;0c" at the prompt. Strip them from replays.
const TERMINAL_QUERY_RE = /\x1b\[(?:[>=]?0?c|[56]n)/g;

function stripTerminalQueries(data) {
  return data.replace(TERMINAL_QUERY_RE, '');
}

/**
 * A server-owned shell. With tmux available, the durable process is a tmux
 * session and our PTY is merely an attached client: many browsers fan out
 * behind one tmux client, and the shell keeps running when the browsers — or
 * this whole server — go away. Without tmux we fall back to spawning the
 * shell directly (no restart persistence).
 */
class PtySession {
  constructor(spec, onEnd) {
    this.id = spec.id;
    this.projectId = spec.projectId;
    this.tmuxName = spec.tmuxName; // null => plain shell fallback
    this.title = spec.title || 'shell';
    this.cwd = spec.cwd;
    this.onEnd = onEnd;
    this.cols = 80;
    this.rows = 24;
    this.exited = false;
    this.killed = false;
    this.reattaches = 0;

    /** @type {Map<object, {cols:number, rows:number}>} ws -> requested size */
    this.clients = new Map();
    /** @type {string[]} */
    this.scrollback = [];
    this.scrollbackBytes = 0;

    this.#spawn();
  }

  #spawn() {
    const env = { ...process.env, TERM: 'xterm-256color' };
    delete env.TMUX; // permit launching even when this server runs inside tmux

    const opts = { name: 'xterm-256color', cwd: this.cwd, cols: this.cols, rows: this.rows, env };

    this.pty = this.tmuxName
      ? // -A: attach when the session already exists (boot restore / re-attach),
        // create it otherwise. Same command both ways.
        pty.spawn(
          'tmux',
          ['-L', TMUX_SOCKET, '-f', TMUX_CONF, 'new-session', '-A', '-s', this.tmuxName, '-c', this.cwd],
          opts,
        )
      : pty.spawn(DEFAULT_SHELL, [], opts);

    this.pty.onData((data) => {
      this.#appendScrollback(data);
      this.#broadcast({ type: 'output', data });
    });

    this.pty.onExit(({ exitCode }) => void this.#handlePtyExit(exitCode));
  }

  async #handlePtyExit(exitCode) {
    if (this.exited) return;
    // With tmux, our PTY dying usually means the *client* detached (e.g. tmux
    // server hiccup, manual detach), not that the shell ended. Re-attach while
    // the tmux session is still alive.
    if (
      !this.killed &&
      this.tmuxName &&
      this.reattaches < MAX_REATTACHES &&
      (await tmuxHasSession(this.tmuxName))
    ) {
      this.reattaches += 1;
      this.#spawn();
      return;
    }
    this.exited = true;
    this.#broadcast({ type: 'exit', exitCode });
    this.onEnd?.(this);
  }

  #appendScrollback(data) {
    this.scrollback.push(data);
    this.scrollbackBytes += Buffer.byteLength(data);
    while (this.scrollbackBytes > SCROLLBACK_CAP && this.scrollback.length > 1) {
      this.scrollbackBytes -= Buffer.byteLength(this.scrollback.shift());
    }
  }

  #broadcast(msg) {
    const payload = JSON.stringify(msg);
    for (const ws of this.clients.keys()) {
      try {
        ws.send(payload);
      } catch {
        // socket gone; close handler will detach it
      }
    }
  }

  attach(ws) {
    this.clients.set(ws, { cols: this.cols, rows: this.rows });
    // Replay buffered output so this client sees the current screen. Strip stale
    // terminal queries first (see stripTerminalQueries) so the new client doesn't
    // answer them and pollute the shell's input line. Joining before stripping
    // also handles queries that were split across PTY data chunks.
    if (this.scrollback.length) {
      const data = stripTerminalQueries(this.scrollback.join(''));
      ws.send(JSON.stringify({ type: 'output', data }));
    }
    if (this.exited) {
      ws.send(JSON.stringify({ type: 'exit', exitCode: 0 }));
    }
    this.#applyResize();
  }

  detach(ws) {
    this.clients.delete(ws);
    this.#applyResize();
  }

  setClientSize(ws, cols, rows) {
    const c = this.clients.get(ws);
    if (!c || !Number.isFinite(cols) || !Number.isFinite(rows)) return;
    c.cols = cols;
    c.rows = rows;
    this.#applyResize();
  }

  // Resize the PTY to the smallest size any viewer requested (tmux-style), so
  // no attached client sees clipped output. tmux follows our single client.
  #applyResize() {
    if (this.clients.size === 0 || this.exited) return;
    let cols = Infinity;
    let rows = Infinity;
    for (const c of this.clients.values()) {
      cols = Math.min(cols, c.cols);
      rows = Math.min(rows, c.rows);
    }
    if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 1 || rows < 1) return;
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    try {
      this.pty.resize(cols, rows);
    } catch {
      // ignore resize failures (e.g. process exiting)
    }
  }

  write(data) {
    if (!this.exited) this.pty.write(data);
  }

  /** Really terminate the shell (≠ detach): kill tmux session + our client. */
  async kill() {
    this.killed = true;
    if (this.tmuxName) {
      try {
        await tmuxExec(['kill-session', '-t', `=${this.tmuxName}`]);
      } catch {
        // already gone
      }
    }
    try {
      this.pty.kill();
    } catch {
      // already dead
    }
  }
}

class SessionManager {
  constructor() {
    /** @type {Map<string, PtySession>} */
    this.sessions = new Map();
  }

  /** Detect tmux, then re-adopt sessions that survived our last shutdown. */
  async init() {
    try {
      await pexec('tmux', ['-V'], { timeout: 3000 });
      tmuxEnabled = true;
    } catch {
      console.warn('[sessions] tmux not found — shells will NOT survive server restarts');
    }

    for (const rec of store.getSessions()) {
      if (!tmuxEnabled || !rec.tmuxName) {
        store.removeSession(rec.id);
        continue;
      }
      const project = store.getProject(rec.projectId);
      if (!project || !(await tmuxHasSession(rec.tmuxName))) {
        store.removeSession(rec.id); // project deleted or shell ended while we were down
        continue;
      }
      this.sessions.set(
        rec.id,
        new PtySession({ ...rec, cwd: project.path }, (s) => this.#cleanup(s.id)),
      );
    }
    if (this.sessions.size) {
      console.log(`[sessions] restored ${this.sessions.size} tmux-backed session(s)`);
    }
  }

  create(project) {
    const id = crypto.randomUUID();
    const rec = {
      id,
      projectId: project.id,
      title: 'shell',
      tmuxName: tmuxEnabled ? `am_${sanitizeName(project.name)}_${id.slice(0, 8)}` : null,
      createdAt: new Date().toISOString(),
    };
    if (rec.tmuxName) store.addSession(rec);
    const session = new PtySession({ ...rec, cwd: project.path }, (s) => this.#cleanup(s.id));
    this.sessions.set(id, session);
    return session;
  }

  get(id) {
    return this.sessions.get(id);
  }

  listForProject(projectId) {
    return [...this.sessions.values()]
      .filter((s) => s.projectId === projectId && !s.exited)
      .map((s) => ({ id: s.id, title: s.title, clients: s.clients.size, persistent: !!s.tmuxName }));
  }

  rename(id, title) {
    const s = this.sessions.get(id);
    if (!s) return false;
    s.title = title;
    if (s.tmuxName) store.updateSession(id, { title });
    return true;
  }

  async kill(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    await s.kill();
    this.#cleanup(id);
  }

  async killForProject(projectId) {
    const targets = [...this.sessions.values()].filter((s) => s.projectId === projectId);
    await Promise.all(targets.map((s) => this.kill(s.id)));
  }

  // Idempotent: drop the persisted record now, keep the in-memory session
  // around briefly so attached clients receive their 'exit' frame first.
  #cleanup(id) {
    store.removeSession(id);
    setTimeout(() => this.sessions.delete(id), 2000);
  }
}

export const sessionManager = new SessionManager();

export async function sessionsPlugin(fastify) {
  const requireAuth = makeRequireAuth(fastify);
  const auth = { preHandler: [requireAuth] };

  fastify.get('/api/projects/:id/sessions', auth, async (request, reply) => {
    const project = store.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'no such project' });
    return sessionManager.listForProject(project.id);
  });

  fastify.post('/api/projects/:id/sessions', auth, async (request, reply) => {
    const project = store.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'no such project' });
    const session = sessionManager.create(project);
    return { id: session.id, title: session.title };
  });

  fastify.patch('/api/sessions/:id', auth, async (request, reply) => {
    const { title } = request.body ?? {};
    if (typeof title !== 'string' || !title.trim()) {
      return reply.code(400).send({ error: 'title required' });
    }
    const ok = sessionManager.rename(request.params.id, title.trim());
    if (!ok) return reply.code(404).send({ error: 'no such session' });
    return { ok: true };
  });

  fastify.delete('/api/sessions/:id', auth, async (request) => {
    await sessionManager.kill(request.params.id);
    return { ok: true };
  });
}
