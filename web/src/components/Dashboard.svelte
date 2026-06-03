<script>
  import { onMount } from 'svelte';
  import { api } from '../lib/api.js';
  import { app } from '../lib/session.svelte.js';
  import ProjectView from './ProjectView.svelte';

  let projects = $state([]);
  let gitInfo = $state({}); // project id -> { isRepo, branch, additions, deletions, ... }
  let active = $state(null);
  let name = $state('');
  let path = $state('');
  let error = $state('');
  let showPrefs = $state(false);

  async function load() {
    projects = (await api.getProjects()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
    loadGit();
  }

  async function loadGit() {
    const entries = await Promise.all(
      projects.map((p) =>
        api
          .getGit(p.id)
          .then((g) => [p.id, g])
          .catch(() => [p.id, null]),
      ),
    );
    gitInfo = Object.fromEntries(entries);
  }

  onMount(() => {
    load();
    const timer = setInterval(loadGit, 12000); // keep branch/diffstat fresh
    return () => clearInterval(timer);
  });

  async function addProject(e) {
    e.preventDefault();
    error = '';
    try {
      await api.addProject(name, path);
      name = '';
      path = '';
      await load();
    } catch (err) {
      error = err.message;
    }
  }

  async function remove(p) {
    if (!confirm(`Remove project "${p.name}"? (its shells will be closed)`)) return;
    await api.removeProject(p.id);
    if (active?.id === p.id) active = null;
    await load();
  }

  async function savePrefs() {
    app.prefs = await api.setPrefs($state.snapshot(app.prefs));
  }

  async function logout() {
    await api.logout();
    app.authed = false;
  }
</script>

<div class="layout">
  <aside>
    <header>
      <strong>AgentManager</strong>
      <button onclick={() => (showPrefs = !showPrefs)} title="Preferences">⚙</button>
    </header>

    {#if showPrefs}
      <div class="prefs">
        <label>
          Font family
          <input bind:value={app.prefs.fontFamily} onchange={savePrefs} />
        </label>
        <label>
          Font size
          <input type="number" min="8" max="32" bind:value={app.prefs.fontSize} onchange={savePrefs} />
        </label>
        <label>
          Theme
          <select bind:value={app.prefs.theme} onchange={savePrefs}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </div>
    {/if}

    <nav>
      {#each projects as p (p.id)}
        <div class="proj" class:active={active?.id === p.id}>
          <button class="proj-name" onclick={() => (active = p)}>
            <span>{p.name}</span>
            <small class="muted">{p.path}</small>
            {#if gitInfo[p.id]?.isRepo}
              {@const g = gitInfo[p.id]}
              <small class="git">
                <span class="branch" title="current branch">⎇ {g.branch ?? 'detached'}</span>
                {#if g.additions || g.deletions}
                  <span class="add">+{g.additions}</span><span class="del">−{g.deletions}</span>
                {/if}
                {#if g.ahead}<span class="ahead" title="ahead of upstream">↑{g.ahead}</span>{/if}
                {#if g.behind}<span class="behind" title="behind upstream">↓{g.behind}</span>{/if}
              </small>
            {/if}
          </button>
          <button class="x" title="Remove" onclick={() => remove(p)}>✕</button>
        </div>
      {:else}
        <p class="muted empty">No projects yet. Add one below.</p>
      {/each}
    </nav>

    <form class="add" onsubmit={addProject}>
      <input bind:value={name} placeholder="Project name" />
      <input bind:value={path} placeholder="/absolute/path or ~/path" />
      {#if error}<p class="error">{error}</p>{/if}
      <button class="primary" disabled={!name || !path}>Add project</button>
    </form>

    <footer>
      <button onclick={logout}>Log out</button>
    </footer>
  </aside>

  <main>
    {#if active}
      {#key active.id}
        <ProjectView project={active} />
      {/key}
    {:else}
      <div class="center">Select or add a project to get started.</div>
    {/if}
  </main>
</div>

<style>
  .layout {
    display: grid;
    grid-template-columns: 300px 1fr;
    height: 100%;
  }
  aside {
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: var(--panel);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
  }
  nav {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
  }
  .proj {
    display: flex;
    align-items: stretch;
    border-radius: 6px;
  }
  .proj.active {
    background: var(--panel-2);
  }
  .proj-name {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    border: none;
    background: none;
    text-align: left;
    padding: 8px 10px;
  }
  .proj-name small {
    font-size: 11px;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .proj-name small.git {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 2px;
    max-width: none;
    font-variant-numeric: tabular-nums;
  }
  .branch {
    color: var(--accent);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .add {
    color: #4ec97a;
  }
  .del {
    color: var(--danger);
  }
  .ahead,
  .behind {
    color: var(--muted);
  }
  .x {
    border: none;
    background: none;
    color: var(--muted);
  }
  .x:hover {
    color: var(--danger);
  }
  .empty {
    padding: 8px 10px;
  }
  .prefs,
  .add {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
  }
  .add {
    border-bottom: none;
    border-top: 1px solid var(--border);
  }
  .prefs label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--muted);
  }
  footer {
    padding: 12px 14px;
    border-top: 1px solid var(--border);
  }
  main {
    overflow: hidden;
  }
</style>
