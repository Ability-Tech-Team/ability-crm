import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forwardDevAuthCall, withoutCookieDomain } from './devAuthProxy';

const API = 'https://api.example.com/crm';
const CLEARED_COOKIE =
  'access_token=; Domain=.example.com; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None';

function apiRequest(path: string, headers: Record<string, string> = {}) {
  return new Request(`http://localhost:9994/api/dev-proxy/crm/0/auth/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      'x-auth-mode': 'cookie',
      cookie: 'access_token=abc',
      ...headers,
    },
    body: '{}',
  });
}

function logoutAnswer() {
  const headers = new Headers({ 'content-type': 'application/json' });
  headers.append('set-cookie', CLEARED_COOKIE);
  return new Response('{"success":true}', { status: 201, headers });
}

const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  upstream.mockResolvedValue(logoutAnswer());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('withoutCookieDomain', () => {
  it('removes only the Domain attribute', () => {
    expect(withoutCookieDomain(CLEARED_COOKIE)).toBe(
      'access_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None',
    );
  });
});

describe('forwardDevAuthCall', () => {
  it('forwards sign-out with the cookie and clears it on localhost', async () => {
    const response = await forwardDevAuthCall(apiRequest('logout'), API, ['logout'], upstream);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.getSetCookie()).toEqual([
      'access_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None',
    ]);

    const [target, init] = upstream.mock.calls[0];
    expect(target).toBe(`${API}/auth/logout`);
    const sent = new Headers(init?.headers);
    expect(sent.get('cookie')).toBe('access_token=abc');
    expect(sent.get('x-auth-mode')).toBe('cookie');
    expect(sent.get('host')).toBeNull();
  });

  it("forwards an administrator's password reset, two segments deep", async () => {
    await forwardDevAuthCall(apiRequest('reset-password/7f3c-91'), API, ['reset-password', '7f3c-91'], upstream);
    expect(upstream.mock.calls[0][0]).toBe(`${API}/auth/reset-password/7f3c-91`);
  });

  it.each([
    ['outside next dev', 'production', API, ['logout'], 'same-origin'],
    ['for an address not in API_ALLOWED_URLS', 'development', null, ['logout'], 'same-origin'],
    ['from another site', 'development', API, ['logout'], 'cross-site'],
    ['for a path leaving auth/', 'development', API, ['..', 'roles'], 'same-origin'],
  ] as const)('answers 404 %s', async (_label, env, baseUrl, segments, site) => {
    vi.stubEnv('NODE_ENV', env);
    const response = await forwardDevAuthCall(
      apiRequest('logout', { 'sec-fetch-site': site }),
      baseUrl,
      segments,
      upstream,
    );
    expect(response.status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
});
