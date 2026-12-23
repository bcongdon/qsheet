const EVENT_TYPES = [
  'canvas.created',
  'canvas.updated',
  'canvas.submitted',
  'canvas.archived',
  'draft',
  'submitted',
];

const RECONNECT_MS = 3000;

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
    const json = await result.json().catch(() => ({})); // a proxy's own error page isn't JSON
    if (result.ok) return json;
    const error = new Error(json.error || `Request failed (${result.status})`);
    throw Object.assign(error, { status: result.status });
  }

  return {
    restore: () => boot.draft || boot.submission,
    /** `tab` says which tab is saving and what it last saw; `keepalive` lets the request outlive the page. */
    save: (model, { tab, keepalive } = {}) =>
      request(`${canvas}/draft`, 'PUT', { ...model, tab }, { keepalive }),
    /** Adds unsaved answers (`{ rev, base, model }`) to whatever the server has now, and returns the result. */
    merge: (unsaved) => request(`${canvas}/draft/merge`, 'POST', unsaved),
    load: () => request(canvas),
    submit: (payload) => request(`${canvas}/submit`, 'POST', payload),
    reopen: () => request(`${canvas}/reopen`, 'POST', {}),
    list: () => request('canvases?status=all'),
    saveAccent: (accent) => request('settings/accent', 'PUT', { accent }),
    /**
     * `onReconnect` runs when the stream is back after a break, since events sent meanwhile are lost. A tab in the
     * background gives its stream up: over HTTP/1.1 a browser opens six connections to a server and no more, so six
     * open tabs would leave none for saving.
     */
    events(callback, onReconnect) {
      let source;
      let retry;
      let isResuming = false;

      function connect() {
        source = new EventSource(`${prefix}/api/events`);
        for (const type of EVENT_TYPES)
          source.addEventListener(type, (event) => callback(JSON.parse(event.data)));
        source.onopen = () => {
          if (isResuming) onReconnect();
          isResuming = false;
        };
        source.onerror = () => {
          isResuming = true;
          // The browser retries a dropped connection, but gives up for good on an error page from a proxy.
          if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, RECONNECT_MS);
        };
      }

      function pause() {
        clearTimeout(retry);
        source?.close();
        source = null;
        isResuming = true;
      }

      if (!document.hidden) connect();
      else isResuming = true;
      document.addEventListener('visibilitychange', () => {
        pause();
        if (!document.hidden) connect();
      });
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
