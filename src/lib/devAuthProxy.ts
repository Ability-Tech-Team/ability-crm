import { isDevApiProxyEnabled } from './devApiProxy';

/**
 * Local development only (`next dev`): the API's `/auth/...` calls (sign-out,
 * change password, and an administrator's password reset). The dev proxy's
 * rewrite (src/lib/devApiProxy.ts) leaves them out and sends them to a route
 * handler that calls this.
 *
 * The backend sets its `access_token` cookie for its parent domain
 * (`Domain=.ability-tech.com`, observed 2026-12-07), and a browser on
 * `localhost` ignores a cookie for another domain, so sign-out couldn't clear
 * it. A rewrite can't change the answer's headers, so these calls go through
 * here, which forwards them the same way and removes `Domain`. Outside
 * `next dev` this answers 404.
 */

/** The path under `auth/`: plain segments only, so it can't leave `auth/`. */
const AUTH_PATH_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;

/** Connection and encoding headers stay with each hop; `fetch` decodes. */
const HOP_REQUEST_HEADERS = new Set([
  'accept-encoding',
  'connection',
  'content-length',
  'expect',
  'host',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'set-cookie',
  'transfer-encoding',
]);

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/** One `Set-Cookie` value without its `Domain` attribute. */
export function withoutCookieDomain(setCookie: string): string {
  return setCookie
    .split(';')
    .filter((part, index) => index === 0 || !/^\s*domain\s*=/i.test(part))
    .join(';');
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}

/**
 * Forwards `<baseUrl>/auth/<segments>` with the request's method, headers,
 * body, and query, and returns the answer with each cookie's `Domain`
 * removed. Same-origin requests only, as the rewrite (`Sec-Fetch-Site`), and
 * only to a configured `baseUrl`.
 */
export async function forwardDevAuthCall(
  request: Request,
  baseUrl: string | null,
  segments: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const site = request.headers.get('sec-fetch-site');
  if (
    !isDevApiProxyEnabled() ||
    !baseUrl ||
    (site !== 'same-origin' && site !== 'none') ||
    segments.length === 0 ||
    !segments.every((segment) => AUTH_PATH_SEGMENT.test(segment))
  ) {
    return notFound();
  }

  const headers = new Headers();
  request.headers.forEach((value, name) => {
    if (!HOP_REQUEST_HEADERS.has(name)) headers.set(name, value);
  });

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetchImpl(
      `${baseUrl}/auth/${segments.join('/')}${new URL(request.url).search}`,
      {
        method: request.method,
        headers,
        body: hasBody ? await request.arrayBuffer() : undefined,
        cache: 'no-store',
        redirect: 'manual',
      },
    );
  } catch {
    return new Response(null, { status: 502 });
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, name) => {
    if (!HOP_RESPONSE_HEADERS.has(name)) responseHeaders.set(name, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) {
    responseHeaders.append('set-cookie', withoutCookieDomain(cookie));
  }

  return new Response(
    NULL_BODY_STATUSES.has(upstream.status) || request.method === 'HEAD'
      ? null
      : upstream.body,
    {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    },
  );
}
