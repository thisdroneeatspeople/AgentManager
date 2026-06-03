<script>
  import { api } from '../lib/api.js';
  import { app } from '../lib/session.svelte.js';

  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(e) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const res = await api.login(password);
      if (res.prefs) app.prefs = res.prefs;
      app.authed = true;
    } catch (err) {
      error = err.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="center">
  <form class="card" onsubmit={submit}>
    <h1>AgentManager</h1>
    <p class="muted">Sign in to manage your shells.</p>
    <!-- svelte-ignore a11y_autofocus -->
    <input type="password" bind:value={password} placeholder="Password" autofocus />
    {#if error}<p class="error">{error}</p>{/if}
    <button class="primary" disabled={busy || !password}>
      {busy ? 'Signing in…' : 'Log in'}
    </button>
  </form>
</div>

<style>
  .card {
    width: 320px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 28px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  h1 {
    margin: 0;
    font-size: 22px;
  }
  p {
    margin: 0;
  }
</style>
