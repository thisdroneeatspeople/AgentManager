// Shared reactive app state (Svelte 5 runes in a module).
export const app = $state({
  authed: false,
  prefs: {
    fontFamily: 'Menlo, Monaco, "Courier New", monospace',
    fontSize: 14,
    theme: 'dark',
  },
});
