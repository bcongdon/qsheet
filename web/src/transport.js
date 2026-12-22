const EVENT_TYPES = [
  'canvas.created',
  'canvas.updated',
  'canvas.submitted',
  'canvas.archived',
  'draft',
  'submitted',
];

/**
 * How the page loads and stores answers. A live page talks to the daemon; a standalone file ('static') keeps
 * everything in this browser. Both have the same members.
 */
export function transport(boot) {
  const prefix = (boot.basePath || '').replace(/\/$/, '');
  const href = (id) => `${prefix}${id ? `/c/${id}` : '/'}`;
  return { href, ...(boot.mode === 'static' ? browserStorage(boot) : daemon(boot, prefix)) };
}

function daemon(boot, prefix) {
  const canvas = `canvases/${boot.meta?.id}`;

  async function request(endpoint, method = 'GET', body, { keepalive = false } = {}) {
    const result = await fetch(`${prefix}/api/${endpoint}`, {
      method,
      keepalive,
      headers: { 'Content-Type': 'application/json', 'X-Qsheet-Request': '1' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = await result.json();
    if (result.ok) return json;
    const error = new Error(json.error || `Request failed (${result.status})`);
    throw Object.assign(error, { status: result.status });
  }

  return {
    restore: () => boot.draft || boot.submission,
    /** `keepalive` lets the request outlive the page. */
    save: (model, { keepalive } = {}) => request(`${canvas}/draft`, 'PUT', model, { keepalive }),
    submit: (payload) => request(`${canvas}/submit`, 'POST', payload),
    reopen: () => request(`${canvas}/reopen`, 'POST', {}),
    list: () => request('canvases?status=all'),
    saveAccent: (accent) => request('settings/accent', 'PUT', { accent }),
    events(callback) {
      const source = new EventSource(`${prefix}/api/events`);
      for (const type of EVENT_TYPES)
        source.addEventListener(type, (event) => callback(JSON.parse(event.data)));
    },
  };
}

function browserStorage(boot) {
  const key = `qsheet:draft:${boot.docHash || boot.meta?.id || 'document'}`;

  function store(value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  return {
    restore() {
      try {
        return JSON.parse(localStorage.getItem(key)) || boot.draft;
      } catch {
        return boot.draft;
      }
    },
    async save(model) {
      store(model);
      return model;
    },
    async submit(payload) {
      store(payload);
      return { submission: payload };
    },
    async reopen() {
      try {
        localStorage.removeItem(key);
      } catch {}
      return { ...boot.meta, status: 'pending' };
    },
    list: async () => boot.canvases || [boot.meta],
    // The accent picker is hidden and nothing else changes the canvas, so there is nothing to save or follow.
    saveAccent: async () => {},
    events() {},
  };
}
