<script>
  import { onMount } from 'svelte';
  import { api } from './lib/api.js';
  import { app } from './lib/session.svelte.js';
  import Login from './components/Login.svelte';
  import Dashboard from './components/Dashboard.svelte';

  let loading = $state(true);

  onMount(async () => {
    try {
      const me = await api.me();
      app.authed = me.authed;
      if (me.prefs) app.prefs = me.prefs;
    } catch {
      // treat as logged out
    }
    loading = false;
  });
</script>

{#if loading}
  <div class="center">Loading…</div>
{:else if !app.authed}
  <Login />
{:else}
  <Dashboard />
{/if}
