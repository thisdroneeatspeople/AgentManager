<script>
  import { onDestroy } from 'svelte';
  import { Xterm, XtermAddon } from '@battlefieldduck/xterm-svelte';
  import { app } from '../lib/session.svelte.js';

  let { sessionId } = $props();

  let terminal = $state();
  let container;
  let fitAddon;
  let ws;
  let resizeObserver;
  let rightClickCapture;

  const themes = {
    dark: { background: '#15171c', foreground: '#d6d9e0', cursor: '#d6d9e0' },
    light: { background: '#ffffff', foreground: '#1a1a1a', cursor: '#1a1a1a' },
  };

  // xterm options derived from user prefs.
  const options = $derived({
    fontFamily: app.prefs.fontFamily,
    fontSize: Number(app.prefs.fontSize) || 14,
    cursorBlink: true,
    scrollback: 5000,
    theme: themes[app.prefs.theme] ?? themes.dark,
  });

  async function onLoad() {
    const { FitAddon } = await XtermAddon.FitAddon();
    fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    fit();
    connect();

    resizeObserver = new ResizeObserver(() => fit());
    if (container) resizeObserver.observe(container);

    // Select-to-copy: write selection to clipboard whenever it changes.
    terminal.onSelectionChange(() => {
      const sel = terminal.getSelection();
      if (sel) navigator.clipboard.writeText(sel).catch(() => {});
    });

    // Intercept right-click in the capture phase so xterm never forwards it to
    // the PTY. Without this, tmux's mouse handler fires first: its event bytes
    // land ahead of the pasted text (causing leading-character loss) and tmux
    // may act on the right-click itself (causing the session-swap symptom).
    if (!isMac && container) {
      rightClickCapture = (e) => { if (e.button === 2) e.stopPropagation(); };
      container.addEventListener('mousedown', rightClickCapture, { capture: true });
    }
  }

  // On Mac the native context menu handles copy/paste; elsewhere right-click pastes
  // from clipboard (Windows/Linux terminal convention).
  const isMac = /Mac/i.test(navigator.platform);

  async function onContextMenu(e) {
    if (isMac) return;
    e.preventDefault();
    try {
      const text = await navigator.clipboard.readText();
      if (text && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data: text }));
      }
    } catch {
      // clipboard read denied or unavailable — do nothing
    }
  }

  function fit() {
    if (!fitAddon || !terminal || !container) return;
    if (container.clientWidth === 0 || container.clientHeight === 0) return; // hidden tab
    try {
      fitAddon.fit();
    } catch {
      return;
    }
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }));
    }
  }

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws/sessions/${sessionId}`);
    ws.onopen = () => fit();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'output') terminal?.write(msg.data);
      else if (msg.type === 'exit') terminal?.write('\r\n\x1b[2m[process exited]\x1b[0m\r\n');
    };
  }

  function onData(data) {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data }));
    }
  }

  // Apply pref changes (font/theme) to the live terminal.
  $effect(() => {
    const o = options;
    if (!terminal) return;
    terminal.options.fontFamily = o.fontFamily;
    terminal.options.fontSize = o.fontSize;
    terminal.options.theme = o.theme;
    queueMicrotask(fit);
  });

  onDestroy(() => {
    resizeObserver?.disconnect();
    ws?.close();
    if (rightClickCapture && container) {
      container.removeEventListener('mousedown', rightClickCapture, { capture: true });
    }
  });
</script>

<div class="term" bind:this={container} oncontextmenu={onContextMenu}>
  <!-- style is spread onto xterm-svelte's wrapper div; without an explicit
       height it collapses to xterm's default 24 rows and FitAddon can't grow. -->
  <Xterm bind:terminal {options} {onLoad} {onData} style="width:100%;height:100%" />
</div>

<style>
  .term {
    width: 100%;
    height: 100%;
    padding: 6px;
  }
</style>
