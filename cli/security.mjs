import { timingSafeEqual, randomBytes } from 'node:crypto';

export function constantEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function securityHeaders(res, { safeHtml = false, nonce } = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'self' ${safeHtml ? `'nonce-${nonce}' 'wasm-unsafe-eval'` : "'unsafe-inline' 'wasm-unsafe-eval'"}; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; frame-src 'self' about:; media-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  );
}

/** Apply to every request, before routing or reading any body. Returns false after response. */
export function securityGate(req, res, { port, publicUrl, token, safeHtml = false } = {}) {
  const nonce = randomBytes(18).toString('base64');
  res.qsheetNonce = nonce;
  securityHeaders(res, { safeHtml, nonce });
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]);
  let configured;
  if (publicUrl && publicUrl !== 'auto') {
    configured = new URL(publicUrl);
    hosts.add(configured.host);
    origins.add(configured.origin);
  }
  const deny = (message, status = 403) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: message }));
    return false;
  };
  if (!hosts.has(req.headers.host)) return deny('Host is not allowed');
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    if (
      req.headers['x-qsheet-request'] !== '1' ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json'
    )
      return deny('Mutations require X-Qsheet-Request: 1 and Content-Type: application/json');
    if (req.headers.origin && !origins.has(req.headers.origin)) return deny('Origin is not allowed');
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
      return deny('Sec-Fetch-Site is not allowed');
  }
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host}`);
  } catch {
    return deny('Invalid URL');
  }
  if (token) {
    const candidate = url.searchParams.get('t');
    if (candidate !== null) {
      if (req.method !== 'GET' || !constantEqual(candidate, token)) return deny('Invalid token');
      // Auth tokens are never retained in redirects, browser history, or logs.
      url.searchParams.delete('t');
      const base = configured?.pathname.replace(/\/$/, '') || '';
      let redirect = url.pathname;
      if (base && !redirect.startsWith(`${base}/`) && redirect !== base) redirect = base + redirect;
      const secure = configured?.protocol === 'https:' || req.headers['x-forwarded-proto'] === 'https';
      res.writeHead(302, {
        'Set-Cookie': `qsheet_auth=${encodeURIComponent(token)}; Path=${base || '/'}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
        Location: redirect + url.search,
        'Cache-Control': 'no-store',
      });
      res.end();
      return false;
    }
    const cookie = req.headers.cookie
      ?.split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('qsheet_auth='));
    let cookieToken = '';
    try {
      cookieToken = decodeURIComponent(cookie?.slice('qsheet_auth='.length) || '');
    } catch {}
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
    if (!constantEqual(cookieToken, token) && !constantEqual(bearer, token))
      return deny('Authentication required', 401);
  }
  return true;
}
