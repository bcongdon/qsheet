export function transport(boot) {
  const prefix = (boot.basePath || '').replace(/\/$/, '');
  const key = `qsheet:draft:${boot.docHash || boot.meta?.id || 'document'}`;
  async function request(endpoint, method = 'GET', body, { keepalive = false } = {}) {
    const result = await fetch(`${prefix}/api/${endpoint}`, {
      method,
      keepalive,
      headers: { 'Content-Type': 'application/json', 'X-Qsheet-Request': '1' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = await result.json();
    if (!result.ok)
      throw Object.assign(new Error(json.error || `Request failed (${result.status})`), {
        status: result.status,
      });
    return json;
  }
  return {
    restore() {
      if (boot.mode !== 'static') return boot.draft || boot.submission;
      try {
        return JSON.parse(localStorage.getItem(key)) || boot.draft;
      } catch {
        return boot.draft;
      }
    },
    async save(model, options) {
      if (boot.mode === 'static') {
        try {
          localStorage.setItem(key, JSON.stringify(model));
        } catch {}
        return model;
      }
      return request(`canvases/${boot.meta.id}/draft`, 'PUT', model, options);
    },
    async submit(payload) {
      if (boot.mode === 'static') {
        try {
          localStorage.setItem(key, JSON.stringify(payload));
        } catch {}
        return { submission: payload };
      }
      return request(`canvases/${boot.meta.id}/submit`, 'POST', payload);
    },
    async reopen() {
      if (boot.mode === 'static') {
        try {
          localStorage.removeItem(key);
        } catch {}
        return { ...boot.meta, status: 'pending' };
      }
      return request(`canvases/${boot.meta.id}/reopen`, 'POST', {});
    },
    list() {
      return boot.mode === 'static'
        ? Promise.resolve(boot.canvases || [boot.meta])
        : request('canvases?status=all');
    },
    saveAccent(accent) {
      return request('settings/accent', 'PUT', { accent });
    },
    get(id, rev) {
      return request(`canvases/${encodeURIComponent(id)}${rev ? `?rev=${rev}` : ''}`);
    },
    events(callback) {
      if (boot.mode === 'static') return () => {};
      const source = new EventSource(`${prefix}/api/events`);
      for (const type of [
        'canvas.created',
        'canvas.updated',
        'canvas.submitted',
        'canvas.archived',
        'draft',
        'submitted',
      ])
        source.addEventListener(type, (event) => callback(JSON.parse(event.data)));
      return () => source.close();
    },
    href(id) {
      return `${prefix}${id ? `/c/${id}` : '/'}`;
    },
  };
}
export async function copyJSON(payload) {
  const text = JSON.stringify(payload, null, 2);
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}
export function downloadJSON(payload) {
  const link = document.createElement('a'),
    url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' }),
    );
  link.href = url;
  link.download = `${payload.canvas_id}.response.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
