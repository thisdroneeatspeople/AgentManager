import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { store } from './store.js';
import { makeRequireAuth } from './auth.js';

const pexec = promisify(execFile);

function run(cmd, args, cwd, timeout = 8000) {
  return pexec(cmd, args, { cwd, timeout, maxBuffer: 8 * 1024 * 1024 });
}

function firstLine(s) {
  return String(s || '').split('\n')[0].trim();
}

// ---- git working-tree info (cheap; used for the project sidebar) ----------

export async function getGitInfo(cwd) {
  try {
    await run('git', ['rev-parse', '--is-inside-work-tree'], cwd, 3000);
  } catch {
    return { isRepo: false };
  }

  const info = { isRepo: true, branch: null, additions: 0, deletions: 0, ahead: null, behind: null };

  try {
    info.branch = (await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], cwd, 3000)).stdout.trim();
  } catch {
    /* detached or empty repo */
  }

  try {
    const { stdout } = await run('git', ['diff', '--numstat', 'HEAD'], cwd, 5000);
    for (const line of stdout.split('\n')) {
      if (!line) continue;
      const [a, d] = line.split('\t');
      if (a !== '-') info.additions += Number(a) || 0; // '-' marks binary files
      if (d !== '-') info.deletions += Number(d) || 0;
    }
  } catch {
    /* no commits yet, etc. */
  }

  try {
    const { stdout } = await run(
      'git',
      ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'],
      cwd,
      3000,
    );
    const [behind, ahead] = stdout.trim().split(/\s+/).map(Number);
    info.behind = behind;
    info.ahead = ahead;
  } catch {
    /* no upstream configured */
  }

  info.dirty = info.additions > 0 || info.deletions > 0;
  return info;
}

// ---- gh pull-request + CI check rollup (network; used for the header) -----

// Map a statusCheckRollup entry to a coarse bucket the UI can color.
function bucketOf(c) {
  if (c.__typename === 'CheckRun') {
    if (c.status && c.status !== 'COMPLETED') return 'pending';
    switch (c.conclusion) {
      case 'SUCCESS':
      case 'NEUTRAL':
        return 'pass';
      case 'SKIPPED':
        return 'skipping';
      case 'CANCELLED':
        return 'cancel';
      case 'FAILURE':
      case 'TIMED_OUT':
      case 'ACTION_REQUIRED':
      case 'STARTUP_FAILURE':
        return 'fail';
      default:
        return 'pending';
    }
  }
  // StatusContext (legacy commit statuses)
  switch (c.state) {
    case 'SUCCESS':
      return 'pass';
    case 'ERROR':
    case 'FAILURE':
      return 'fail';
    case 'PENDING':
    case 'EXPECTED':
    default:
      return 'pending';
  }
}

function summarize(checks) {
  const s = { pass: 0, fail: 0, pending: 0, skipping: 0, cancel: 0, total: checks.length };
  for (const c of checks) s[c.bucket] = (s[c.bucket] || 0) + 1;
  s.overall = s.total === 0 ? 'none' : s.fail ? 'fail' : s.pending ? 'pending' : 'pass';
  return s;
}

export async function getPrInfo(cwd) {
  let stdout;
  try {
    ({ stdout } = await run(
      'gh',
      ['pr', 'view', '--json', 'number,title,url,state,statusCheckRollup'],
      cwd,
      15000,
    ));
  } catch (err) {
    if (err.code === 'ENOENT') return { hasPR: false, ghAvailable: false };
    const msg = err.stderr || err.message || '';
    if (/no pull requests found/i.test(msg)) return { hasPR: false, ghAvailable: true };
    // not a GitHub repo, no remote, auth problem, etc. — surface briefly.
    return { hasPR: false, ghAvailable: true, error: firstLine(msg) };
  }

  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    return { hasPR: false, ghAvailable: true };
  }

  const checks = (data.statusCheckRollup || []).map((c) => ({
    name: c.name || c.context || 'check',
    bucket: bucketOf(c),
    url: c.detailsUrl || c.targetUrl || data.url,
  }));
  const summary = summarize(checks);

  return {
    hasPR: true,
    ghAvailable: true,
    number: data.number,
    title: data.title,
    url: data.url,
    state: data.state,
    checks,
    summary,
    overall: summary.overall,
  };
}

// ---- tiny TTL cache so the UI can poll without hammering git/gh -----------

const cache = new Map(); // key -> { at, value }

async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

export async function gitPlugin(fastify) {
  const requireAuth = makeRequireAuth(fastify);
  const auth = { preHandler: [requireAuth] };

  fastify.get('/api/projects/:id/git', auth, async (request, reply) => {
    const project = store.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'no such project' });
    return cached(`git:${project.path}`, 2000, () => getGitInfo(project.path));
  });

  fastify.get('/api/projects/:id/pr', auth, async (request, reply) => {
    const project = store.getProject(request.params.id);
    if (!project) return reply.code(404).send({ error: 'no such project' });
    return cached(`pr:${project.path}`, 15000, () => getPrInfo(project.path));
  });
}
