export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

let onUnauthorized = () => {};
let onPasswordChangeRequired = () => {};
export const setHandlers = (a, b) => { onUnauthorized = a; onPasswordChangeRequired = b; };

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', 'network');
  }
  return res;
}

async function json(method, url, body, { quiet } = {}) {
  const res = await request(method, url, body);
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && !quiet && !url.startsWith('/api/auth/login')) onUnauthorized();
    if (res.status === 403 && data.code === 'password_change_required') onPasswordChangeRequired();
    throw new ApiError(res.status, data.error || 'Something went wrong.', data.code);
  }
  return data;
}

export const api = {
  get: (u, o) => json('GET', u, undefined, o),
  post: (u, b = {}, o) => json('POST', u, b, o),
  patch: (u, b = {}, o) => json('PATCH', u, b, o),
  put: (u, b = {}, o) => json('PUT', u, b, o),
  del: (u, o) => json('DELETE', u, undefined, o),
  /** Download a CSV through fetch so errors are shown instead of navigating away. */
  async download(url) {
    const res = await request('GET', url);
    if (!res.ok) {
      let data = {};
      try { data = await res.json(); } catch {}
      if (res.status === 401) onUnauthorized();
      throw new ApiError(res.status, data.error || 'Export failed.', data.code);
    }
    const cd = res.headers.get('content-disposition') || '';
    const name = /filename="([^"]+)"/.exec(cd)?.[1] || 'export.csv';
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};
