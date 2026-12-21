import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchMediaBlob, mediaFrameSandbox, openMediaInNewTab } from './downloadFile';

function stubMedia(body: string, contentType: string, status = 200) {
  const fetchMock = vi.fn(
    async () => new Response(body, { status, headers: { 'Content-Type': contentType } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchMediaBlob', () => {
  it('asks this app’s media proxy for the file', async () => {
    const fetchMock = stubMedia('x', 'image/png');
    await fetchMediaBlob('https://bucket.s3.eu-west-1.amazonaws.com/a.png');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/media',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ url: 'https://bucket.s3.eu-west-1.amazonaws.com/a.png' }),
      }),
    );
  });

  it('fails when the proxy refuses the file', async () => {
    stubMedia('{}', 'application/json', 403);
    await expect(fetchMediaBlob('https://x.example/a.png')).rejects.toThrow();
  });

  it.each(['application/octet-stream', 'text/html', 'application/pdf'])(
    'types a PDF as a PDF when storage says %s',
    async (contentType) => {
      stubMedia('%PDF-1.4 <script>alert(1)</script>', contentType);
      const blob = await fetchMediaBlob('https://x.example/a.pdf');

      expect(blob.type).toBe('application/pdf');
      expect(await blob.text()).toBe('%PDF-1.4 <script>alert(1)</script>');
    },
  );
});

describe('the frame of a file', () => {
  it('has no sandbox for a PDF, which browsers refuse to show in one', async () => {
    stubMedia('%PDF-1.4', 'application/octet-stream');
    expect(mediaFrameSandbox(await fetchMediaBlob('https://x.example/a.pdf'))).toBeNull();
  });

  it.each([
    ['<script>alert(1)</script>', 'text/html'],
    ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'],
    ['png', 'image/png'],
  ])('stays sandboxed for other content, even named .pdf (%s)', async (body, contentType) => {
    stubMedia(body, contentType);
    expect(mediaFrameSandbox(await fetchMediaBlob('https://x.example/a.pdf'))).toBe('');
  });

  it.each([
    ['%PDF-1.4', 'application/pdf', null],
    ['<script>alert(1)</script>', 'text/html', ''],
  ])('opens in a new tab with that sandbox (%s)', async (body, contentType, sandbox) => {
    stubMedia(body, contentType);
    const attributes = new Map<string, string>();
    const frame = {
      style: {},
      setAttribute: (name: string, value: string) => attributes.set(name, value),
    };
    const replaceChildren = vi.fn();
    vi.stubGlobal('window', {
      open: () => ({
        opener: {},
        document: {
          title: '',
          body: { style: {}, replaceChildren },
          createElement: () => frame,
        },
      }),
      setTimeout: () => 0,
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file');

    openMediaInNewTab('https://x.example/a.pdf');
    await vi.waitFor(() => expect(replaceChildren).toHaveBeenCalledWith(frame));

    expect(attributes.get('sandbox') ?? null).toBe(sandbox);
  });
});
