<script>
  import { onMount } from 'svelte';
  import { api } from '../lib/api.js';
  import Terminal from './Terminal.svelte';

  let { project } = $props();

  let sessions = $state([]);
  let activeId = $state(null);
  let busy = $state(false);
  let pr = $state(null); // open-PR + CI rollup for this project's current branch

  async function load() {
    sessions = await api.getSessions(project.id);
    if (!sessions.some((s) => s.id === activeId)) {
      activeId = sessions[0]?.id ?? null;
    }
  }

  async function loadPr() {
    try {
      pr = await api.getPr(project.id);
    } catch {
      pr = null;
    }
  }

  onMount(() => {
    load();
    loadPr();
    const timer = setInterval(loadPr, 30000); // CI status drifts; refresh periodically
    return () => clearInterval(timer);
  });

  async function newShell() {
    busy = true;
    try {
      const s = await api.createSession(project.id);
      await load();
      activeId = s.id;
    } finally {
      busy = false;
    }
  }

  async function closeShell(id) {
    await api.killSession(id);
    // Drop the tab locally; the Terminal's socket will receive 'exit'.
    sessions = sessions.filter((s) => s.id !== id);
    if (activeId === id) activeId = sessions[0]?.id ?? null;
  }
</script>

<div class="project">
  <div class="tabs">
    <div class="tab-strip">
      {#each sessions as s (s.id)}
        <div class="tab" class:active={s.id === activeId}>
          <button class="tab-label" onclick={() => (activeId = s.id)}>
            {s.title}
            {#if s.clients > 1}<span class="badge" title="{s.clients} viewers">{s.clients}</span>{/if}
          </button>
          <button class="tab-x" title="Close shell" onclick={() => closeShell(s.id)}>✕</button>
        </div>
      {/each}
    </div>
    {#if pr?.hasPR}
      <div class="pr">
        <a
          class="pr-pill"
          href={pr.url}
          target="_blank"
          rel="noopener"
          data-overall={pr.overall}
          title="Open PR #{pr.number} on GitHub"
        >
          <span class="dot"></span>
          PR #{pr.number}
          {#if pr.summary.total}
            <span class="checks-count">{pr.summary.pass}/{pr.summary.total} checks</span>
          {/if}
        </a>

        <div class="pr-popup">
          <div class="pr-popup-title">{pr.title}</div>
          {#if pr.checks.length}
            <ul>
              {#each pr.checks as c, i (i)}
                <li>
                  <span class="dot" data-bucket={c.bucket}></span>
                  <a href={c.url} target="_blank" rel="noopener" title={c.bucket}>{c.name}</a>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="muted">No checks reported.</p>
          {/if}
        </div>
      </div>
    {/if}

    <button class="primary new" disabled={busy} onclick={newShell}>+ New shell</button>
  </div>

  <div class="panes">
    {#each sessions as s (s.id)}
      <div class="pane" class:hidden={s.id !== activeId}>
        <Terminal sessionId={s.id} />
      </div>
    {:else}
      <div class="center">No shells yet. Click “New shell”.</div>
    {/each}
  </div>
</div>

<style>
  .project {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .tabs {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
  }
  .tab-strip {
    display: flex;
    gap: 4px;
    overflow-x: auto;
    flex: 1;
  }
  .tab {
    display: flex;
    align-items: center;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 6px;
  }
  .tab.active {
    border-color: var(--accent);
  }
  .tab-label {
    border: none;
    background: none;
    padding: 6px 10px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .badge {
    background: var(--accent);
    color: #0b1220;
    border-radius: 10px;
    padding: 0 6px;
    font-size: 11px;
    font-weight: 700;
  }
  .tab-x {
    border: none;
    background: none;
    color: var(--muted);
    padding: 6px 8px;
  }
  .tab-x:hover {
    color: var(--danger);
  }
  .new {
    white-space: nowrap;
  }

  /* PR status pill + hover popup */
  .pr {
    position: relative;
  }
  .pr-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    text-decoration: none;
    color: var(--text);
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 10px;
    white-space: nowrap;
  }
  .pr-pill:hover {
    border-color: var(--accent);
  }
  .checks-count {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--muted);
    flex: none;
  }
  .dot[data-bucket='pass'],
  .pr-pill[data-overall='pass'] .dot {
    background: #4ec97a;
  }
  .dot[data-bucket='fail'],
  .pr-pill[data-overall='fail'] .dot {
    background: var(--danger);
  }
  .dot[data-bucket='pending'],
  .pr-pill[data-overall='pending'] .dot {
    background: #e3b341;
  }
  .pr-popup {
    display: none;
    position: absolute;
    right: 0;
    top: 100%;
    margin-top: 6px;
    width: 340px;
    max-height: 60vh;
    overflow-y: auto;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px 12px;
    z-index: 20;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  }
  /* invisible bridge so the cursor can cross the gap without dropping :hover */
  .pr-popup::before {
    content: '';
    position: absolute;
    top: -6px;
    left: 0;
    right: 0;
    height: 6px;
  }
  .pr:hover .pr-popup {
    display: block;
  }
  .pr-popup-title {
    font-weight: 600;
    margin: 0 0 8px;
  }
  .pr-popup ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .pr-popup li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pr-popup li a {
    color: var(--text);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pr-popup li a:hover {
    color: var(--accent);
    text-decoration: underline;
  }
  .panes {
    flex: 1;
    position: relative;
    overflow: hidden;
  }
  .pane {
    position: absolute;
    inset: 0;
  }
  .pane.hidden {
    display: none;
  }
</style>
