import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Session } from '@/src/lib/session';

const readSession = vi.fn<() => Promise<Session | null>>();
vi.mock('@/src/lib/session', () => ({ readSession: () => readSession() }));

const { POST } = await import('./route');

const SIGNED_S3_URL =
  'https://media-bucket.s3.eu-central-1.amazonaws.com/client/file.pdf?X-Amz-Signature=abc';

function session(apiBaseUrl: string | null = 'https://api.example.com/crm'): Session {
  return { details: {} as Session['details'], apiBaseUrl };
}

function mediaRequest(url: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost:9994/api/media', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: JSON.stringify({ url }),
  });
}

const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
  readSession.mockResolvedValue(session());
  upstream.mockResolvedValue(
    new Response('file-bytes', {
      status: 200,
      headers: { 'content-type': 'application/pdf' },
    }),
  );
  vi.stubGlobal('fetch', upstream);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('POST /api/media', () => {
  it('returns the file without the API cookie, which never reaches this app when deployed', async () => {
    const response = await POST(mediaRequest(SIGNED_S3_URL));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.text()).toBe('file-bytes');

    // Only the presigned link is fetched, with no credentials and no API call.
    expect(upstream).toHaveBeenCalledTimes(1);
    const [target, init] = upstream.mock.calls[0];
    expect(String(target)).toBe(SIGNED_S3_URL);
    expect(init?.headers).toBeUndefined();
  });

  it('serves files on the API host from the session', async () => {
    const response = await POST(mediaRequest('https://api.example.com/files/a.png'));
    expect(response.status).toBe(200);
  });

  it('refuses calls from other sites', async () => {
    const response = await POST(
      mediaRequest(SIGNED_S3_URL, { 'sec-fetch-site': 'cross-site' }),
    );
    expect(response.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('refuses a signed-out visitor', async () => {
    readSession.mockResolvedValue(null);
    const response = await POST(mediaRequest(SIGNED_S3_URL));
    expect(response.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ['another host', 'https://evil.example.org/file.pdf'],
    ['plain http', 'http://media-bucket.s3.amazonaws.com/file.pdf'],
    ['credentials in the link', 'https://user:pass@media-bucket.s3.amazonaws.com/file.pdf'],
    ['the API host when the session has no allowed API', 'https://api.example.com/files/a.png'],
  ])('refuses %s', async (label, url) => {
    if (label.startsWith('the API host')) readSession.mockResolvedValue(session(null));
    const response = await POST(mediaRequest(url));
    expect(response.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('does not follow a redirect to a host that is not allowed', async () => {
    upstream.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example.org/file.pdf' },
      }),
    );
    const response = await POST(mediaRequest(SIGNED_S3_URL));
    expect(response.status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('passes on a refusal from storage, such as an expired link', async () => {
    upstream.mockResolvedValueOnce(new Response('expired', { status: 403 }));
    const response = await POST(mediaRequest(SIGNED_S3_URL));
    expect(response.status).toBe(403);
  });
});
