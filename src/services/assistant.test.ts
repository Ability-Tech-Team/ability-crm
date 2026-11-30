import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/src/store/useSessionStore';
import {
  ASSISTANT_CHAT_PATH,
  ASSISTANT_TRANSCRIBE_PATH,
  AssistantRequestError,
  AssistantTranscribeError,
  sendAssistantMessage,
  transcribeAssistantAudio,
} from './assistant';

const payload = {
  session_id: '6f1c2c1e-8f0b-4f7e-9a53-2f6a3f0f5d11',
  message: 'How do I add a ticket?',
  ui_lang: 'en' as const,
};

function answer(status: number, body: unknown) {
  const fetchMock = vi.fn(async () =>
    typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function failure(promise: Promise<unknown>): Promise<AssistantRequestError> {
  const error = await promise.catch((err: unknown) => err);
  expect(error).toBeInstanceOf(AssistantRequestError);
  return error as AssistantRequestError;
}

beforeEach(() => {
  useSessionStore.setState({ mustChangePassword: false, endedReason: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sending a message to the CRM assistant', () => {
  it('posts only the session id, message and language to this app\'s route', async () => {
    const fetchMock = answer(200, { session_id: payload.session_id, answer: '1. Open **Tickets**.', scope: 'allowed' });

    await expect(sendAssistantMessage(payload)).resolves.toEqual({
      sessionId: payload.session_id,
      answer: '1. Open **Tickets**.',
      scope: 'allowed',
      // An older route or service sends no links: none.
      links: [],
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ASSISTANT_CHAT_PATH);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it('ends the session on 401, as any API call does', async () => {
    answer(401, { error: 'unauthorized' });
    expect((await failure(sendAssistantMessage(payload))).kind).toBe('signed_out');
    expect(useSessionStore.getState().endedReason).toBe('expired');
  });

  it('asks for the new password on 403 password_change_required', async () => {
    answer(403, { error: 'password_change_required' });
    expect((await failure(sendAssistantMessage(payload))).kind).toBe('signed_out');
    expect(useSessionStore.getState().mustChangePassword).toBe(true);
    expect(useSessionStore.getState().endedReason).toBeNull();
  });

  it.each([
    ['502', 502, { error: 'assistant_unavailable' }],
    ['400', 400, { error: 'invalid_request' }],
    ['a 401 that is not the route\'s', 401, '<html>proxy</html>'],
    ['a 200 without an answer', 200, { session_id: 's', scope: 'allowed' }],
    ['a 200 that is not JSON', 200, '<html>'],
  ])('reports %s as unavailable, without ending the session', async (_name, status, body) => {
    answer(status, body);
    expect((await failure(sendAssistantMessage(payload))).kind).toBe('unavailable');
    expect(useSessionStore.getState().endedReason).toBeNull();
  });

  it('reports a network error as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    expect((await failure(sendAssistantMessage(payload))).kind).toBe('unavailable');
  });

  it('passes a cancellation on as it is', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    ));
    const controller = new AbortController();
    const sent = sendAssistantMessage(payload, controller.signal);
    controller.abort();
    const error = await sent.catch((err: unknown) => err);
    expect(error).not.toBeInstanceOf(AssistantRequestError);
    expect((error as Error).name).toBe('AbortError');
  });
});

describe('voice input and links (modifications.md)', () => {
  it('sends input_mode "voice" when the message was spoken', async () => {
    const fetchMock = answer(200, { session_id: payload.session_id, answer: 'ok', scope: 'allowed', links: [] });
    await sendAssistantMessage({ ...payload, input_mode: 'voice' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ ...payload, input_mode: 'voice' });
  });

  it('passes an answer\'s links on, and drops links it can\'t read', async () => {
    const links = [{ text: '**Invoices → Add Invoice**', href: '/invoices/create' }];
    answer(200, { session_id: payload.session_id, answer: 'Go to **Invoices → Add Invoice**.', scope: 'allowed', links });
    expect((await sendAssistantMessage(payload)).links).toEqual(links);

    answer(200, { session_id: payload.session_id, answer: 'ok', scope: 'allowed', links: 'broken' });
    await expect(sendAssistantMessage(payload)).resolves.toMatchObject({ answer: 'ok', links: [] });
  });

  const recording = {
    audio: new Blob([new Uint8Array(32)], { type: 'audio/webm;codecs=opus' }),
    fileName: 'voice.webm',
    session_id: payload.session_id,
    ui_lang: 'ar' as const,
  };

  async function transcribeFailure(promise: Promise<unknown>): Promise<AssistantTranscribeError> {
    const error = await promise.catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AssistantTranscribeError);
    return error as AssistantTranscribeError;
  }

  it('posts the recording, the chat id and the language as multipart to this app\'s route', async () => {
    const fetchMock = answer(200, { text: 'How do I add a new ticket?' });
    await expect(transcribeAssistantAudio(recording)).resolves.toBe('How do I add a new ticket?');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(ASSISTANT_TRANSCRIBE_PATH);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    const body = init.body as FormData;
    expect([...body.keys()].sort()).toEqual(['audio', 'session_id', 'ui_lang']);
    expect(body.get('session_id')).toBe(payload.session_id);
    expect(body.get('ui_lang')).toBe('ar');
    const audio = body.get('audio') as File;
    expect(audio.name).toBe('voice.webm');
    expect(audio.type).toBe('audio/webm;codecs=opus');
  });

  it('passes an empty transcript on as ""', async () => {
    answer(200, { text: '' });
    await expect(transcribeAssistantAudio(recording)).resolves.toBe('');
  });

  it('ends the session on 401, and asks for the new password on 403', async () => {
    answer(401, { error: 'unauthorized' });
    expect((await transcribeFailure(transcribeAssistantAudio(recording))).kind).toBe('signed_out');
    expect(useSessionStore.getState().endedReason).toBe('expired');

    useSessionStore.setState({ endedReason: null });
    answer(403, { error: 'password_change_required' });
    expect((await transcribeFailure(transcribeAssistantAudio(recording))).kind).toBe('signed_out');
    expect(useSessionStore.getState().mustChangePassword).toBe(true);
  });

  it.each([
    ['413', 413, { error: 'too_large' }, 'too_large'],
    ['400', 400, { error: 'invalid_request' }, 'unavailable'],
    ['502', 502, { error: 'transcription_unavailable' }, 'unavailable'],
    ['a 200 without text', 200, { transcript: 'x' }, 'unavailable'],
  ] as const)('reports %s as %s', async (_name, status, body, kind) => {
    answer(status, body);
    expect((await transcribeFailure(transcribeAssistantAudio(recording))).kind).toBe(kind);
    expect(useSessionStore.getState().endedReason).toBeNull();
  });

  it('reports a network error as unavailable, and passes a cancellation on as it is', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    expect((await transcribeFailure(transcribeAssistantAudio(recording))).kind).toBe('unavailable');

    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
    ));
    const controller = new AbortController();
    const sent = transcribeAssistantAudio(recording, controller.signal);
    controller.abort();
    const error = await sent.catch((err: unknown) => err);
    expect(error).not.toBeInstanceOf(AssistantTranscribeError);
    expect((error as Error).name).toBe('AbortError');
  });
});
