async function req(method, url, body) {
  const opts = { method, credentials: 'include', headers: {} };
  if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}

export const api = {
  me: () => req('GET', '/api/me'),
  login: (password) => req('POST', '/api/login', { password }),
  logout: () => req('POST', '/api/logout'),
  setPrefs: (prefs) => req('PUT', '/api/prefs', prefs),
  getProjects: () => req('GET', '/api/projects'),
  addProject: (name, path) => req('POST', '/api/projects', { name, path }),
  removeProject: (id) => req('DELETE', `/api/projects/${id}`),
  getGit: (projectId) => req('GET', `/api/projects/${projectId}/git`),
  getPr: (projectId) => req('GET', `/api/projects/${projectId}/pr`),
  getSessions: (projectId) => req('GET', `/api/projects/${projectId}/sessions`),
  createSession: (projectId) => req('POST', `/api/projects/${projectId}/sessions`),
  renameSession: (id, title) => req('PATCH', `/api/sessions/${id}`, { title }),
  killSession: (id) => req('DELETE', `/api/sessions/${id}`),
};
