import { NextRequest, NextResponse } from 'next/server';
import {
  ASSISTANT_TRANSCRIBE_BODY_MAX_BYTES,
  handleAssistantTranscribe,
  readCappedBody,
  type AssistantRouteProblem,
} from '@/src/lib/assistantProxy';
import { readSession } from '@/src/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The backend's HttpOnly session cookie (docs/ABILITY-CRM-BACKEND-CHANGES.md). */
const API_SESSION_COOKIE = 'access_token';

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function report(problem: AssistantRouteProblem, detail?: string) {
  // The reason stays in the server log; never the audio, never the browser.
  console.warn(`[assistant] ${problem}${detail ? `: ${detail}` : ''}`);
}

/**
 * Voice input for the CRM assistant chat (src/lib/assistantProxy.ts): the
 * browser sends `multipart/form-data` with `audio`, `session_id`, and
 * `ui_lang`, and gets `{ text }` for the chat's input box. Who is asking comes
 * from the session, never from the body.
 */
export async function POST(request: NextRequest) {
  // Only this app's own pages: the call spends the employee's session.
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return json({ error: 'forbidden' }, 403);

  // Nobody signed in: refused before the recording is read.
  const session = await readSession();
  if (!session?.apiBaseUrl) return json({ error: 'unauthorized' }, 401);

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    return json({ error: 'invalid_request' }, 400);
  }

  let bytes: Uint8Array<ArrayBuffer> | null;
  try {
    bytes = await readCappedBody(
      request.body,
      request.headers.get('content-length'),
      ASSISTANT_TRANSCRIBE_BODY_MAX_BYTES,
    );
  } catch {
    return json({ error: 'invalid_request' }, 400);
  }
  if (!bytes) return json({ error: 'too_large' }, 413);

  let form: FormData | null;
  try {
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    form = null;
  }

  const result = await handleAssistantTranscribe(
    {
      form,
      apiBaseUrl: session.apiBaseUrl,
      apiToken: request.cookies.get(API_SESSION_COOKIE)?.value?.trim() || null,
      assistantUrl: process.env.CRM_ASSISTANT_URL ?? null,
    },
    { report },
  );

  return json(result.body, result.status);
}
