import { z } from 'zod';
import {
  ASSISTANT_SCOPES,
  type AssistantInputMode,
  type AssistantLanguage,
  type AssistantLink,
  type AssistantScope,
} from '@/src/lib/assistantChat';
import { useSessionStore } from '@/src/store/useSessionStore';

/**
 * The CRM assistant chat. The browser calls only this app's own routes,
 * `POST /api/assistant/chat` and `POST /api/assistant/transcribe`
 * (src/lib/assistantProxy.ts), never the assistant service: who is asking and
 * which screens they may ask about are decided on the server, from the
 * session.
 */
export const ASSISTANT_CHAT_PATH = '/api/assistant/chat';
export const ASSISTANT_TRANSCRIBE_PATH = '/api/assistant/transcribe';

/** The route waits up to 15 s for the menu and 60 s for the assistant. */
export const ASSISTANT_CLIENT_TIMEOUT_MS = 80_000;
/** The route waits up to 15 s for the menu and 30 s for the transcription. */
export const ASSISTANT_TRANSCRIBE_CLIENT_TIMEOUT_MS = 50_000;

export interface AssistantMessagePayload {
  session_id: string;
  message: string;
  ui_lang: AssistantLanguage;
  /** Sent only for a spoken message; a typed one leaves it out. */
  input_mode?: AssistantInputMode;
}

export interface AssistantReply {
  sessionId: string;
  answer: string;
  scope: AssistantScope;
  links: AssistantLink[];
}

/**
 * `signed_out`: the API ended the session or wants a new password; the app
 * reacts as it does to any API call (SessionGate). `unavailable`: anything
 * else that isn't an answer.
 */
export class AssistantRequestError extends Error {
  constructor(readonly kind: 'signed_out' | 'unavailable') {
    super(
      kind === 'signed_out'
        ? 'The session ended'
        : 'The CRM assistant is unavailable',
    );
    this.name = 'AssistantRequestError';
  }
}

const replySchema = z.object({
  session_id: z.string().min(1),
  answer: z.string(),
  scope: z.enum(ASSISTANT_SCOPES),
  // Missing or unreadable (an older route or service): no links.
  links: z
    .array(z.object({ text: z.string().min(1), href: z.string().min(1) }))
    .catch([]),
});

export function toAssistantReply(data: unknown): AssistantReply {
  const parsed = replySchema.safeParse(data);
  if (!parsed.success) throw new AssistantRequestError('unavailable');
  return {
    sessionId: parsed.data.session_id,
    answer: parsed.data.answer,
    scope: parsed.data.scope,
    links: parsed.data.links,
  };
}

function withTimeout(
  signal: AbortSignal | undefined,
  timeoutMs = ASSISTANT_CLIENT_TIMEOUT_MS,
): {
  signal: AbortSignal;
  done: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forward = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', forward, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forward);
    },
  };
}

/**
 * Sends one message. A cancelled call rejects with the abort error, which the
 * caller ignores; every other failure is an AssistantRequestError.
 */
export async function sendAssistantMessage(
  payload: AssistantMessagePayload,
  signal?: AbortSignal,
): Promise<AssistantReply> {
  const timed = withTimeout(signal);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(ASSISTANT_CHAT_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: timed.signal,
    });
    data = await response.json().catch(() => null);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AssistantRequestError('unavailable');
  } finally {
    timed.done();
  }

  if (response.status === 200) return toAssistantReply(data);
  if (reactToSessionEnd(response.status, data)) {
    throw new AssistantRequestError('signed_out');
  }
  throw new AssistantRequestError('unavailable');
}

/**
 * The app's reaction to a route that says the session ended or needs a new
 * password, as for any API call (SessionGate). True when it was one of those.
 */
function reactToSessionEnd(status: number, data: unknown): boolean {
  const code = (data as { error?: unknown } | null)?.error;
  if (status === 401 && code === 'unauthorized') {
    useSessionStore.getState().markSessionEnded('expired');
    return true;
  }
  if (status === 403 && code === 'password_change_required') {
    useSessionStore.getState().setMustChangePassword(true);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Voice input

export interface AssistantRecording {
  audio: Blob;
  /** `voice.webm`, `voice.mp4`, …, matching the recording's type. */
  fileName: string;
  session_id: string;
  ui_lang: AssistantLanguage;
}

/**
 * `signed_out`: as for a message. `too_large`: the recording is over the
 * assistant's limit. `unavailable`: anything else that isn't a transcript.
 */
export class AssistantTranscribeError extends Error {
  constructor(readonly kind: 'signed_out' | 'too_large' | 'unavailable') {
    super(
      kind === 'signed_out'
        ? 'The session ended'
        : kind === 'too_large'
          ? 'The recording is too long'
          : 'Voice input is unavailable',
    );
    this.name = 'AssistantTranscribeError';
  }
}

const transcriptSchema = z.object({ text: z.string() });

/**
 * Turns one recording into text for the input box; an empty text means no
 * speech was heard. A cancelled call rejects with the abort error, which the
 * caller ignores; every other failure is an AssistantTranscribeError.
 */
export async function transcribeAssistantAudio(
  recording: AssistantRecording,
  signal?: AbortSignal,
): Promise<string> {
  const body = new FormData();
  body.append('audio', recording.audio, recording.fileName);
  body.append('session_id', recording.session_id);
  body.append('ui_lang', recording.ui_lang);

  const timed = withTimeout(signal, ASSISTANT_TRANSCRIBE_CLIENT_TIMEOUT_MS);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(ASSISTANT_TRANSCRIBE_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      body,
      cache: 'no-store',
      signal: timed.signal,
    });
    data = await response.json().catch(() => null);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AssistantTranscribeError('unavailable');
  } finally {
    timed.done();
  }

  if (response.status === 200) {
    const parsed = transcriptSchema.safeParse(data);
    if (!parsed.success) throw new AssistantTranscribeError('unavailable');
    return parsed.data.text;
  }
  if (reactToSessionEnd(response.status, data)) {
    throw new AssistantTranscribeError('signed_out');
  }
  if (response.status === 413) throw new AssistantTranscribeError('too_large');
  throw new AssistantTranscribeError('unavailable');
}
