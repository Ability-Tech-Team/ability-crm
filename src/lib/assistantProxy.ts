import 'server-only';
import { z } from 'zod';
import { readEnvelopeFailure } from './apiErrors';
import {
  ASSISTANT_AUDIO_MAX_BYTES,
  ASSISTANT_INPUT_MODES,
  ASSISTANT_MESSAGE_MAX,
  ASSISTANT_SCOPES,
  readAssistantLinks,
  type AssistantLink,
} from './assistantChat';

/**
 * The server side of the CRM assistant chat (`src/app/api/assistant/chat`) and
 * of its voice input (`src/app/api/assistant/transcribe`). The contract is the
 * assistant's `docs/frontend/assistant-chat-spec.md`, changed by its
 * `docs/frontend/modifications.md` (voice input, page links), which wins.
 *
 * The assistant service (`CRM_ASSISTANT_URL`, `POST /chat`) has no sign-in of
 * its own: it believes the `user_id` and `menu` it receives, and the menu
 * decides which CRM screens the employee may ask about. So this route decides
 * both on the server and ignores whatever the browser says about them:
 *
 * 1. the employee's `access_token` (the API's HttpOnly cookie) is sent to the
 *    API's `GET /roles/get-role-privileges`, read again for every message so a
 *    permission change applies at once;
 * 2. only once the API has accepted that token are the employee's id and name
 *    taken from it;
 * 3. the message goes to the assistant with that id, name, and the menu exactly
 *    as the API answered it.
 *
 * The menu is read in English: the assistant matches screen names against an
 * English catalog, whatever language the employee uses.
 *
 * A recording (`POST /transcribe`) goes through the same check: the menu read
 * is how the API accepts the token, even though no menu is forwarded, because
 * every recording costs the assistant's speech quota.
 */

export const ASSISTANT_MENU_TIMEOUT_MS = 15_000;
export const ASSISTANT_TIMEOUT_MS = 60_000;
/** A message is at most 2000 characters; anything far bigger isn't a chat message. */
export const ASSISTANT_BODY_MAX_BYTES = 32 * 1024;
export const ASSISTANT_TRANSCRIBE_TIMEOUT_MS = 30_000;
/**
 * The whole multipart body of a recording: the audio's own limit, plus room
 * for the form's text fields and boundaries.
 */
export const ASSISTANT_TRANSCRIBE_BODY_MAX_BYTES = ASSISTANT_AUDIO_MAX_BYTES + 64 * 1024;
const MENU_LANGUAGE = 'en';

export type AssistantRouteError =
  | 'unauthorized'
  | 'password_change_required'
  | 'invalid_request'
  | 'assistant_unavailable';

export type AssistantRouteResult =
  | {
      status: 200;
      body: {
        session_id: string;
        answer: string;
        scope: (typeof ASSISTANT_SCOPES)[number];
        links: AssistantLink[];
      };
    }
  | { status: 400 | 401 | 403 | 502; body: { error: AssistantRouteError } };

export type TranscribeRouteError =
  | 'unauthorized'
  | 'password_change_required'
  | 'invalid_request'
  | 'too_large'
  | 'transcription_unavailable';

export type TranscribeRouteResult =
  | { status: 200; body: { text: string } }
  | { status: 400 | 401 | 403 | 413 | 502; body: { error: TranscribeRouteError } };

/** Why a call failed, for the server log only; never sent to the browser. */
export type AssistantRouteProblem =
  | 'no_assistant_url'
  | 'no_api_token'
  | 'menu_rejected'
  | 'menu_failed'
  | 'token_unreadable'
  | 'assistant_refused'
  | 'assistant_failed'
  | 'assistant_timeout'
  | 'assistant_unreachable'
  | 'assistant_reply_invalid'
  | 'transcription_refused'
  | 'transcription_too_large'
  | 'transcription_failed'
  | 'transcription_timeout'
  | 'transcription_unreachable'
  | 'transcription_reply_invalid';

export type AssistantRouteInput = {
  /** The request body, parsed as JSON (null when it isn't JSON). */
  body: unknown;
  /** The Portal session's API address, already checked against API_ALLOWED_URLS. */
  apiBaseUrl: string | null;
  /** The API's `access_token` cookie, when it reaches this app. */
  apiToken: string | null;
  assistantUrl: string | null;
};

export type AssistantRouteOptions = {
  fetchImpl?: typeof fetch;
  menuTimeoutMs?: number;
  assistantTimeoutMs?: number;
  report?: (problem: AssistantRouteProblem, detail?: string) => void;
};

export type TranscribeRouteInput = Omit<AssistantRouteInput, 'body'> & {
  /**
   * Reads the request body as multipart/form-data: null when it isn't,
   * `too_large` when it is longer than a recording can be. Called only once
   * the API has accepted the caller, so nobody else makes this server read
   * an upload.
   */
  readForm: () => Promise<FormData | null | 'too_large'>;
};

export type TranscribeRouteOptions = Omit<AssistantRouteOptions, 'assistantTimeoutMs'> & {
  transcribeTimeoutMs?: number;
};

const sessionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);
const uiLangSchema = z.enum(['en', 'ar']);

const bodySchema = z.object({
  session_id: sessionIdSchema,
  message: z.string().trim().min(1).max(ASSISTANT_MESSAGE_MAX),
  ui_lang: uiLangSchema,
  // Where the text came from: typed, or spoken into the mic and then sent.
  // Only logged by the assistant; it never changes the answer.
  input_mode: z.enum(ASSISTANT_INPUT_MODES).optional(),
});

const replySchema = z.object({
  session_id: z.string().min(1),
  answer: z.string(),
  scope: z.enum(ASSISTANT_SCOPES),
  // Pages the answer names (modifications.md, modification 2). An older
  // assistant sends none, and a link it can't read only costs that link,
  // never the answer.
  links: z.unknown().optional().transform(readAssistantLinks),
});

const transcribeFormSchema = z.object({
  session_id: sessionIdSchema,
  ui_lang: uiLangSchema,
});

const transcriptSchema = z.object({ text: z.string() });

const claimsSchema = z.object({
  employee_id: z.union([z.string().min(1), z.number()]).transform(String),
  employee_name: z.string().nullish(),
  user_name: z.string().nullish(),
});

const failed = (
  status: 400 | 401 | 403 | 502,
  error: AssistantRouteError,
): AssistantRouteResult => ({ status, body: { error } });

const transcribeFailed = (
  status: 400 | 401 | 403 | 413 | 502,
  error: TranscribeRouteError,
): TranscribeRouteResult => ({ status, body: { error } });

/**
 * The employee in a token the API has just accepted. The signature is the
 * API's to check, and it did: this is only ever called after that.
 */
export function readAcceptedTokenClaims(
  token: string,
): { userId: string; userName: string | undefined } | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const claims = claimsSchema.safeParse(json);
    if (!claims.success) return null;
    const userName = claims.data.employee_name?.trim() || claims.data.user_name?.trim();
    return { userId: claims.data.employee_id, userName: userName || undefined };
  } catch {
    return null;
  }
}

/**
 * A request body read into memory, up to `limit` bytes; null as soon as it is
 * longer (or says it will be), so an oversized upload is refused before it is
 * parsed or forwarded. Nothing is written to disk.
 */
export async function readCappedBody(
  body: ReadableStream<Uint8Array> | null,
  contentLength: string | null,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(contentLength ?? '');
  if (contentLength !== null && Number.isFinite(declared) && declared > limit) return null;
  if (!body) return new Uint8Array();

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function joinUrl(base: string, path: string): string {
  return `${base.trim().replace(/\/+$/, '')}${path}`;
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** Who is asking, once the API has accepted their token, with their menu. */
type AssistantCaller =
  | {
      ok: true;
      assistantUrl: string;
      menu: unknown;
      claims: { userId: string; userName: string | undefined };
    }
  | { ok: false; failure: 'unauthorized' | 'password_change_required' | 'unavailable' };

/**
 * The check both routes make before they call the assistant: the assistant's
 * address is set, the API's cookie reached this server, the API accepts the
 * token (its menu answer), and the token names an employee.
 */
async function checkAssistantCaller(
  input: { apiBaseUrl: string; apiToken: string | null; assistantUrl: string | null },
  options: { fetchImpl: typeof fetch; menuTimeoutMs?: number; report: NonNullable<AssistantRouteOptions['report']> },
): Promise<AssistantCaller> {
  const { fetchImpl, report } = options;
  const assistantUrl = input.assistantUrl?.trim();
  if (!assistantUrl) {
    report('no_assistant_url');
    return { ok: false, failure: 'unavailable' };
  }
  // Without the API's cookie this server can't prove who is asking. That is a
  // deployment problem (the API and this app need a shared cookie domain),
  // not the end of the session, so it doesn't sign the employee out.
  if (!input.apiToken) {
    report('no_api_token');
    return { ok: false, failure: 'unavailable' };
  }

  // The menu, with the employee's own token: this is also the check that
  // the API accepts the token.
  let menu: unknown;
  try {
    const response = await fetchImpl(
      joinUrl(input.apiBaseUrl, '/roles/get-role-privileges'),
      {
        headers: {
          Authorization: `Bearer ${input.apiToken}`,
          Accept: 'application/json',
          'Accept-Language': MENU_LANGUAGE,
          lang: MENU_LANGUAGE,
        },
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(options.menuTimeoutMs ?? ASSISTANT_MENU_TIMEOUT_MS),
      },
    );
    menu = await response.json().catch(() => null);
    const failure = menu === null
      ? { status: response.status, code: null, message: '' }
      : readEnvelopeFailure(menu, response.status);
    if (failure || menu === null) {
      const status = failure?.status ?? response.status;
      if (failure?.code === 'AUTH_PASSWORD_CHANGE_REQUIRED') {
        return { ok: false, failure: 'password_change_required' };
      }
      if (status === 401) return { ok: false, failure: 'unauthorized' };
      report('menu_rejected', `HTTP ${response.status}, status ${status}, ${failure?.code ?? 'no code'}`);
      return { ok: false, failure: 'unavailable' };
    }
    if (!Array.isArray((menu as { result?: unknown }).result)) {
      report('menu_rejected', 'the answer has no result list');
      return { ok: false, failure: 'unavailable' };
    }
  } catch (error) {
    report('menu_failed', isTimeout(error) ? 'timeout' : (error as Error)?.message);
    return { ok: false, failure: 'unavailable' };
  }

  const claims = readAcceptedTokenClaims(input.apiToken);
  if (!claims) {
    report('token_unreadable');
    return { ok: false, failure: 'unavailable' };
  }
  return { ok: true, assistantUrl, menu, claims };
}

export async function handleAssistantChat(
  input: AssistantRouteInput,
  options: AssistantRouteOptions = {},
): Promise<AssistantRouteResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const report = options.report ?? (() => undefined);

  // 1. Signed in: the Portal's session names this client's API.
  if (!input.apiBaseUrl) return failed(401, 'unauthorized');

  // 2. The body: only these fields are read. A user id, name or menu in it is
  // ignored.
  const parsed = bodySchema.safeParse(input.body);
  if (!parsed.success) return failed(400, 'invalid_request');
  const { session_id, message, ui_lang, input_mode } = parsed.data;

  // 3. Who is asking, and their menu.
  const caller = await checkAssistantCaller(
    { apiBaseUrl: input.apiBaseUrl, apiToken: input.apiToken, assistantUrl: input.assistantUrl },
    { fetchImpl, menuTimeoutMs: options.menuTimeoutMs, report },
  );
  if (!caller.ok) {
    if (caller.failure === 'unauthorized') return failed(401, 'unauthorized');
    if (caller.failure === 'password_change_required') {
      return failed(403, 'password_change_required');
    }
    return failed(502, 'assistant_unavailable');
  }
  const { claims, menu } = caller;

  // 4. The assistant.
  const timeoutMs = options.assistantTimeoutMs ?? ASSISTANT_TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(joinUrl(caller.assistantUrl, '/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        user_id: claims.userId,
        session_id,
        ...(claims.userName && { user_name: claims.userName }),
        message,
        ui_lang,
        // Only when the browser said so: a typed message sends what it always did.
        ...(input_mode && { input_mode }),
        menu,
      }),
      cache: 'no-store',
      redirect: 'manual',
      signal,
    });
  } catch (error) {
    report(isTimeout(error) ? 'assistant_timeout' : 'assistant_unreachable');
    return failed(502, 'assistant_unavailable');
  }

  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 422) {
      report('assistant_refused');
      return failed(400, 'invalid_request');
    }
    report('assistant_failed', `HTTP ${response.status}`);
    return failed(502, 'assistant_unavailable');
  }

  let reply: unknown;
  try {
    reply = await response.json();
  } catch (error) {
    report(signal.aborted || isTimeout(error) ? 'assistant_timeout' : 'assistant_reply_invalid');
    return failed(502, 'assistant_unavailable');
  }
  const answer = replySchema.safeParse(reply);
  if (!answer.success) {
    report('assistant_reply_invalid');
    return failed(502, 'assistant_unavailable');
  }

  return {
    status: 200,
    body: {
      session_id: answer.data.session_id,
      answer: answer.data.answer,
      scope: answer.data.scope,
      links: answer.data.links,
    },
  };
}

/**
 * Voice input (modifications.md, modification 1): one recording to the
 * assistant's `POST /transcribe`, and its text back. The text only fills the
 * chat's input box; it becomes a message when the employee presses Send.
 *
 * The audio passes through in memory: it is never written to disk or logged,
 * and the problems reported name only what failed.
 */
export async function handleAssistantTranscribe(
  input: TranscribeRouteInput,
  options: TranscribeRouteOptions = {},
): Promise<TranscribeRouteResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const report = options.report ?? (() => undefined);

  // 1. Signed in, as for the chat: without this anyone could spend the
  // assistant's speech quota.
  if (!input.apiBaseUrl) return transcribeFailed(401, 'unauthorized');

  // 2. Who is asking, before the recording is read: the Portal's cookie is
  // only display data, and the API's acceptance of the token (the menu read)
  // is what proves the caller. The menu isn't forwarded: transcription doesn't
  // depend on permissions.
  const caller = await checkAssistantCaller(
    { apiBaseUrl: input.apiBaseUrl, apiToken: input.apiToken, assistantUrl: input.assistantUrl },
    { fetchImpl, menuTimeoutMs: options.menuTimeoutMs, report },
  );
  if (!caller.ok) {
    if (caller.failure === 'unauthorized') return transcribeFailed(401, 'unauthorized');
    if (caller.failure === 'password_change_required') {
      return transcribeFailed(403, 'password_change_required');
    }
    return transcribeFailed(502, 'transcription_unavailable');
  }

  // 3. The body: the recording, the chat's id, and the language. A user id or
  // name in it is ignored.
  let form: FormData | null | 'too_large';
  try {
    form = await input.readForm();
  } catch {
    form = null;
  }
  if (form === 'too_large') return transcribeFailed(413, 'too_large');
  const audio = form?.get('audio');
  if (!(audio instanceof File) || audio.size === 0) {
    return transcribeFailed(400, 'invalid_request');
  }
  const fields = transcribeFormSchema.safeParse({
    session_id: form?.get('session_id'),
    ui_lang: form?.get('ui_lang'),
  });
  if (!fields.success) return transcribeFailed(400, 'invalid_request');
  if (audio.size > ASSISTANT_AUDIO_MAX_BYTES) return transcribeFailed(413, 'too_large');
  const { session_id, ui_lang } = fields.data;

  // 4. The assistant: the recording as the browser made it (type and name
  // unchanged), with the employee from the session.
  const upstream = new FormData();
  upstream.append('audio', audio, audio.name);
  upstream.append('user_id', caller.claims.userId);
  upstream.append('session_id', session_id);
  if (caller.claims.userName) upstream.append('user_name', caller.claims.userName);
  upstream.append('ui_lang', ui_lang);

  const signal = AbortSignal.timeout(options.transcribeTimeoutMs ?? ASSISTANT_TRANSCRIBE_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(joinUrl(caller.assistantUrl, '/transcribe'), {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: upstream,
      cache: 'no-store',
      redirect: 'manual',
      signal,
    });
  } catch (error) {
    report(isTimeout(error) ? 'transcription_timeout' : 'transcription_unreachable');
    return transcribeFailed(502, 'transcription_unavailable');
  }

  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 413) {
      report('transcription_too_large');
      return transcribeFailed(413, 'too_large');
    }
    if (response.status === 415 || response.status === 422) {
      report('transcription_refused', `HTTP ${response.status}`);
      return transcribeFailed(400, 'invalid_request');
    }
    report('transcription_failed', `HTTP ${response.status}`);
    return transcribeFailed(502, 'transcription_unavailable');
  }

  let reply: unknown;
  try {
    reply = await response.json();
  } catch (error) {
    report(signal.aborted || isTimeout(error) ? 'transcription_timeout' : 'transcription_reply_invalid');
    return transcribeFailed(502, 'transcription_unavailable');
  }
  const transcript = transcriptSchema.safeParse(reply);
  if (!transcript.success) {
    report('transcription_reply_invalid');
    return transcribeFailed(502, 'transcription_unavailable');
  }
  return { status: 200, body: { text: transcript.data.text } };
}
