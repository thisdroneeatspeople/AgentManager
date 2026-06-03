import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const STORE_PATH = path.join(config.dataDir, 'store.json');

const DEFAULTS = {
  prefs: {
    fontFamily: 'Menlo, Monaco, "Courier New", monospace',
    fontSize: 14,
    theme: 'dark',
  },
  projects: [],
  // Shell sessions backed by tmux; reconciled against live tmux state at boot.
  sessions: [],
};

let data;

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    data = {
      prefs: { ...DEFAULTS.prefs, ...(raw.prefs || {}) },
      projects: Array.isArray(raw.projects) ? raw.projects : [],
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
    };
  } catch {
    data = structuredClone(DEFAULTS);
    save();
  }
}

function save() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, STORE_PATH); // atomic replace
}

load();

export const store = {
  getPrefs: () => ({ ...data.prefs }),
  setPrefs(patch) {
    const next = { ...data.prefs };
    if (typeof patch.fontFamily === 'string') next.fontFamily = patch.fontFamily;
    if (Number.isFinite(patch.fontSize)) next.fontSize = patch.fontSize;
    if (patch.theme === 'dark' || patch.theme === 'light') next.theme = patch.theme;
    data.prefs = next;
    save();
    return { ...next };
  },
  getProjects: () => data.projects.map((p) => ({ ...p })),
  getProject: (id) => data.projects.find((p) => p.id === id),
  addProject(project) {
    data.projects.push(project);
    save();
    return { ...project };
  },
  removeProject(id) {
    data.projects = data.projects.filter((p) => p.id !== id);
    save();
  },
  getSessions: () => data.sessions.map((s) => ({ ...s })),
  addSession(session) {
    data.sessions.push(session);
    save();
    return { ...session };
  },
  updateSession(id, patch) {
    const rec = data.sessions.find((s) => s.id === id);
    if (!rec) return;
    if (typeof patch.title === 'string') rec.title = patch.title;
    save();
  },
  removeSession(id) {
    const before = data.sessions.length;
    data.sessions = data.sessions.filter((s) => s.id !== id);
    if (data.sessions.length !== before) save();
  },
};
