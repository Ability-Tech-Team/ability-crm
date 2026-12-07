import { toast } from 'sonner';

/** Says the file couldn't be loaded, in the page's language. */
function showMediaError(): void {
  const isArabic =
    typeof document !== 'undefined' &&
    document.documentElement.lang.toLowerCase().startsWith('ar');

  toast.error(
    isArabic
      ? 'تعذر تحميل هذا الملف. حاول مرة أخرى.'
      : 'Unable to load this file. Please try again.',
  );
}

export async function fetchMediaBlob(
  url: string,
  signal?: AbortSignal,
): Promise<Blob> {
  // This app's media proxy (src/app/api/media/route.ts), which fetches the
  // API's presigned link. Same-origin, so the browser sends the Portal's
  // session cookie with it.
  const response = await fetch('/api/media', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url }),
    cache: 'no-store',
    signal,
  });

  if (!response.ok) throw new Error('Unable to load media');
  return response.blob();
}

export function openMediaInNewTab(url: string): void {
  if (typeof window === 'undefined' || !url) return;

  // Open synchronously so browser popup protection does not block the tab while
  // the media request is in flight.
  const target = window.open('about:blank', '_blank');
  if (!target) return;
  target.opener = null;

  void fetchMediaBlob(url)
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      target.document.title = 'Media preview';
      target.document.body.style.cssText =
        'margin:0;background:#0f172a;width:100vw;height:100vh;overflow:hidden';
      const frame = target.document.createElement('iframe');
      frame.src = objectUrl;
      frame.sandbox.value = '';
      frame.referrerPolicy = 'no-referrer';
      frame.style.cssText = 'border:0;width:100%;height:100%';
      target.document.body.replaceChildren(frame);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    })
    .catch(() => {
      target.close();
      showMediaError();
    });
}

/**
 * Programmatically trigger a download for a remote file via the proxy route.
 */
export function downloadFile(url: string, fileName?: string): void {
  if (typeof window === 'undefined' || !url) {
    return;
  }

  void fetchMediaBlob(url)
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fileName || 'attachment';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    })
    .catch(() => showMediaError());
}
