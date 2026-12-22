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
  const inlineScripts = safeHtml ? `'nonce-${nonce}'` : "'unsafe-inline'";
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'self' ${inlineScripts} 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; frame-src 'self' about:; media-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  );
}

const COOKIE = 'qsheet_auth';

/** Why a write is refused, or null. Other sites can send simple requests here, but not with these headers. */
function mutationProblem({ headers }, origins) {
  const type = headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (headers['x-qsheet-request'] !== '1' || type !== 'application/json')
    return 'Mutations require X-Qsheet-Request: 1 and Content-Type: application/json';
  if (headers.origin && !origins.has(headers.origin)) return 'Origin is not allowed';
  const site = headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) return 'Sec-Fetch-Site is not allowed';
  return null;
}

function cookieToken({ headers }) {
  const cookie = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`));
  try {
    return decodeURIComponent(cookie?.slice(COOKIE.length + 1) || '');
  } catch {
    return '';
  }
}

function bearerToken({ headers }) {
  const { authorization } = headers;
  return authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
}

/** Swap a correct `?t=` for a cookie. Auth tokens are never retained in redirects, browser history, or logs. */
function redirectWithCookie(req, res, url, token, publicURL) {
  url.searchParams.delete('t');
  const base = publicURL?.pathname.replace(/\/$/, '') || '';
  const hasBase = url.pathname === base || url.pathname.startsWith(`${base}/`);
  const isSecure = publicURL?.protocol === 'https:' || req.headers['x-forwarded-proto'] === 'https';
  const attributes = [`Path=${base || '/'}`, 'HttpOnly', 'SameSite=Lax', ...(isSecure ? ['Secure'] : [])];
  res.writeHead(302, {
    'Set-Cookie': `${COOKIE}=${encodeURIComponent(token)}; ${attributes.join('; ')}`,
    Location: (hasBase ? '' : base) + url.pathname + url.search,
    'Cache-Control': 'no-store',
  });
  res.end();
}

/** Apply to every request, before routing or reading any body. Returns false after response. */
export function securityGate(req, res, { port, publicUrl, token, safeHtml = false } = {}) {
  const nonce = randomBytes(18).toString('base64');
  res.qsheetNonce = nonce;
  securityHeaders(res, { safeHtml, nonce });
  const publicURL = publicUrl && publicUrl !== 'auto' ? new URL(publicUrl) : undefined;
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
  const origins = new Set([...hosts].map((host) => `http://${host}`));
  if (publicURL) {
    hosts.add(publicURL.host);
    origins.add(publicURL.origin);
  }
  const deny = (message, status = 403) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: message }));
    return false;
  };

  // An unknown host means another site's name was pointed at this machine (DNS rebinding).
  if (!hosts.has(req.headers.host)) return deny('Host is not allowed');
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const problem = mutationProblem(req, origins);
    if (problem) return deny(problem);
  }
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host}`);
  } catch {
    return deny('Invalid URL');
  }
  if (!token) return true;

  const offered = url.searchParams.get('t');
  if (offered !== null) {
    if (req.method !== 'GET' || !constantEqual(offered, token)) return deny('Invalid token');
    redirectWithCookie(req, res, url, token, publicURL);
    return false;
  }
  if (!constantEqual(cookieToken(req), token) && !constantEqual(bearerToken(req), token))
    return deny('Authentication required', 401);
  return true;
}
