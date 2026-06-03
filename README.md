# AgentManager

A web-based shell manager — like [agent-deck](https://github.com/asheshgoplani/agent-deck)
or [supacode](https://github.com/supabitapp/supacode), but you run it on a server
and reach it from any browser. Manage projects, open real shells in them, and run
full terminal apps (Claude Code, vim, etc.) — with the same live session viewable
from multiple devices at once.

This is an early **proof of concept**.

## Why session sharing "just works"

The defining feature is that a shell started from one device can be viewed and
controlled from another. The trick: **the server owns each shell process.** A
[`node-pty`](https://github.com/microsoft/node-pty) PTY lives in the Node process,
independent of any browser. Browsers *attach* to a session over a WebSocket; the
server broadcasts output to every attached client and replays a scrollback buffer
to anyone who joins late. Closing a browser tab does not kill the shell.

So opening the same session from home and work shows identical live output, and
typing in either drives the same shell. "Take over" and "mirror" are the same
mechanism.

## Stack

- **Backend** (`server/`): Node + [Fastify](https://fastify.dev), `@fastify/websocket`,
  `node-pty`. Storage is a small JSON file (`server/data/store.json`).
- **Frontend** (`web/`): Vite + Svelte 5 SPA using
  [`@battlefieldduck/xterm-svelte`](https://github.com/BattlefieldDuck/xterm-svelte).

## Setup

Requires Node 22+ (developed on Node 24), a C toolchain for `node-pty`
(`make`, `gcc`/`g++`, `python3`), and **tmux** (shells run inside a private tmux
server — `tmux -L agentmanager` — so they survive AgentManager restarts; without
tmux the app still works but shells die with the server).

```bash
cp .env.example .env      # then edit AUTH_PASSWORD and SESSION_SECRET
npm install               # installs both workspaces; compiles node-pty
```

## Run (development)

```bash
npm run dev
```

- Frontend (Vite): http://localhost:5173 — open this.
- Backend (Fastify): http://localhost:3001 — Vite proxies `/api` and `/ws` to it.

## Run (single-process, for LAN use)

```bash
npm run build             # builds the SPA into web/dist
npm start                 # Fastify serves the SPA + API on PORT (default 3001)
```

Then open `http://<host>:3001`.

## Usage

1. Log in with `AUTH_PASSWORD`.
2. Add a project pointing at a directory (e.g. `/home/you/git/something`).
3. Open the project and click **New shell**. Run anything — `ls`, `vim`, `claude`.
4. Open the same project/shell in another browser or device → live mirror.
5. Set font family/size/theme in the prefs panel; it's stored server-side and
   syncs to every device.

### GitHub / git integration

If a project's directory is a git repo, the sidebar shows its current **branch**
and working-tree **+additions / −deletions** (and ahead/behind vs upstream when
set). If the current branch has an open PR (via the `gh` CLI), the project header
shows a **PR pill** with a pass/fail/pending dot and a `passed/total` count; hover
it for a popup listing every CI check with its status, linking to the run.

This shells out to `git` and [`gh`](https://cli.github.com) as the server's OS
user, using that user's `gh` auth (`gh auth status`). Results are cached briefly
(git ~2s, gh ~15s) so the UI can poll without hammering the GitHub API. If `gh`
isn't installed or authed, the sidebar git info still works and the PR pill simply
doesn't appear.

## Security

This is **localhost-only** by default (`BIND_HOST=127.0.0.1`).

> ⚠️ Anyone who knows the password gets a **full shell as the OS user running the
> server**. There is no sandboxing. Do not expose this to the public internet.
> For remote access, put it behind a VPN/tunnel (Tailscale, WireGuard, SSH
> forwarding) or an authenticating reverse proxy with TLS.

## Session persistence

Shells are tmux sessions (named `am_<project>_<id>`) on a private tmux server,
and AgentManager's PTY is just an attached client. Restarting AgentManager
re-attaches to the surviving tmux sessions (recorded in `store.json`,
reconciled against live tmux state at boot) — your running Claude Code/vim/etc.
picks up right where it was. Closing a shell tab in the UI does a real
`tmux kill-session`. Inspect them directly with `tmux -L agentmanager ls`.

Note: this survives AgentManager restarts, not host reboots.

## Known limitations (POC)

- Single user (one shared password).
- No split panes — multiple shells per project are shown as tabs.
- No per-project access control, audit log, or rate limiting.
