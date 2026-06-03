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
  });
</script>

<div class="term" bind:this={container}>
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
