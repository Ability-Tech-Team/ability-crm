import { describe, expect, it } from 'vitest';
import {
  handleAssistantChat,
  handleAssistantTranscribe,
  readAcceptedTokenClaims,
  readCappedBody,
  type AssistantRouteInput,
  type AssistantRouteProblem,
  type TranscribeRouteInput,
} from './assistantProxy';

const API = 'https://api.example.invalid/crm';
const ASSISTANT = 'http://assistant.internal:8000';
const SESSION = '6f1c2c1e-8f0b-4f7e-9a53-2f6a3f0f5d11';

function token(payload: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256', typ: 'JWT' })}.${part(payload)}.signature`;
}

const EMPLOYEE_TOKEN = token({
  employee_id: '1d1c6b52-0000-4000-8000-000000000042',
  employee_name: 'Sara Ahmed',
  user_name: 'sara',
  role_id: 'role-1',
  aud: 'crm',
});

const MENU = {
  result: [
    {
      menuName: 'Tickets',
      id: 16,
      menuitems: [
        { id: 66, name: 'Add Ticket', href: '/tickets/add', privileges: [{ id: 34, name: 'Read', status: 1 }] },
      ],
    },
  ],
  success: true,
  statusCode: 200,
  is_maintenance: false,
};

type Call = { url: string; init: RequestInit };

/** A fetch that answers the API's menu route and the assistant's /chat from these handlers. */
function fakeFetch({
  menu = () => Response.json(MENU),
  assistant = (body: Record<string, unknown>) =>
    Response.json({ session_id: body.session_id, answer: '1. Open **Tickets** > Add Ticket.', scope: 'allowed' }),
}: {
  menu?: (init: RequestInit) => Response | Promise<Response>;
  assistant?: (body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>;
} = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === `${API}/roles/get-role-privileges`) return menu(init);
    if (url === `${ASSISTANT}/chat`) return assistant(JSON.parse(String(init.body)), init);
    throw new TypeError(`fetch failed: ${url}`);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const input = (overrides: Partial<AssistantRouteInput> = {}): AssistantRouteInput => ({
  body: { session_id: SESSION, message: '  How do I add a ticket?  ', ui_lang: 'en' },
  apiBaseUrl: API,
  apiToken: EMPLOYEE_TOKEN,
  assistantUrl: ASSISTANT,
  ...overrides,
});

function reporter() {
  const problems: AssistantRouteProblem[] = [];
  return { problems, report: (problem: AssistantRouteProblem) => problems.push(problem) };
}

/** A fetch that never answers, but stops when its signal does. */
const neverAnswers = (init: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

describe('the assistant chat route', () => {
  it('passes the reply through unchanged', async () => {
    const { fetchImpl } = fakeFetch();
    await expect(handleAssistantChat(input(), { fetchImpl })).resolves.toEqual({
      status: 200,
      body: { session_id: SESSION, answer: '1. Open **Tickets** > Add Ticket.', scope: 'allowed', links: [] },
    });
  });

  it('asks the API for the menu in English with the employee\'s own token, and sends it unchanged', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await handleAssistantChat(input({ body: { session_id: SESSION, message: 'إزاي أضيف تذكرة؟', ui_lang: 'ar' } }), { fetchImpl });

    const menuCall = calls[0];
    const headers = menuCall.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${EMPLOYEE_TOKEN}`);
    expect(headers.lang).toBe('en');
    expect(headers['Accept-Language']).toBe('en');
    expect(menuCall.init.cache).toBe('no-store');

    expect(calls[1].init.method).toBe('POST');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      user_id: '1d1c6b52-0000-4000-8000-000000000042',
      session_id: SESSION,
      user_name: 'Sara Ahmed',
      message: 'إزاي أضيف تذكرة؟',
      ui_lang: 'ar',
      menu: MENU,
    });
  });

  it('ignores a user id, name or menu in the browser\'s body', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const result = await handleAssistantChat(
      input({
        body: {
          session_id: SESSION,
          message: 'How do I add a user?',
          ui_lang: 'en',
          user_id: 'someone-else',
          user_name: 'Admin',
          menu: { result: [{ menuName: 'Users', id: 23, menuitems: [{ id: 113, name: 'Add User' }] }] },
        },
      }),
      { fetchImpl },
    );
    expect(result.status).toBe(200);
    const sent = JSON.parse(String(calls[1].init.body));
    expect(sent.user_id).toBe('1d1c6b52-0000-4000-8000-000000000042');
    expect(sent.user_name).toBe('Sara Ahmed');
    expect(sent.menu).toEqual(MENU);
  });

  it('fetches the menu again for every message', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await handleAssistantChat(input(), { fetchImpl });
    await handleAssistantChat(input(), { fetchImpl });
    expect(calls.filter((call) => call.url.endsWith('/roles/get-role-privileges'))).toHaveLength(2);
  });

  it('answers 401 when nobody is signed in', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await expect(handleAssistantChat(input({ apiBaseUrl: null }), { fetchImpl })).resolves.toEqual({
      status: 401,
      body: { error: 'unauthorized' },
    });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['no body', null],
    ['an empty message', { session_id: SESSION, message: '   ', ui_lang: 'en' }],
    ['a message over 2000 characters', { session_id: SESSION, message: 'x'.repeat(2001), ui_lang: 'en' }],
    ['an unknown language', { session_id: SESSION, message: 'hi', ui_lang: 'fr' }],
    ['no session id', { message: 'hi', ui_lang: 'en' }],
    ['a session id with other characters', { session_id: 'a b', message: 'hi', ui_lang: 'en' }],
  ])('answers 400 for %s', async (_name, body) => {
    const { fetchImpl, calls } = fakeFetch();
    await expect(handleAssistantChat(input({ body }), { fetchImpl })).resolves.toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
    expect(calls).toHaveLength(0);
  });

  it('answers 401 when the API no longer accepts the token (HTTP 200, statusCode 401)', async () => {
    const { fetchImpl, calls } = fakeFetch({
      menu: () =>
        Response.json({ result: { message: 'Unauthorized', message_code: 'AUTH_INVALID_CREDENTIALS' }, success: false, statusCode: 401 }),
    });
    await expect(handleAssistantChat(input(), { fetchImpl })).resolves.toEqual({
      status: 401,
      body: { error: 'unauthorized' },
    });
    expect(calls).toHaveLength(1);
  });

  it('answers 403 when the API wants a new password first', async () => {
    const { fetchImpl } = fakeFetch({
      menu: () =>
        Response.json({ result: { message: 'x', message_code: 'AUTH_PASSWORD_CHANGE_REQUIRED' }, success: false, statusCode: 403 }),
    });
    await expect(handleAssistantChat(input(), { fetchImpl })).resolves.toEqual({
      status: 403,
      body: { error: 'password_change_required' },
    });
  });

  it('answers 502 without signing out when the API cookie does not reach this server', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const { problems, report } = reporter();
    await expect(handleAssistantChat(input({ apiToken: null }), { fetchImpl, report })).resolves.toEqual({
      status: 502,
      body: { error: 'assistant_unavailable' },
    });
    expect(problems).toEqual(['no_api_token']);
    expect(calls).toHaveLength(0);
  });

  it('answers 502 when CRM_ASSISTANT_URL is not set', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const { problems, report } = reporter();
    const result = await handleAssistantChat(input({ assistantUrl: ' ' }), { fetchImpl, report });
    expect(result).toEqual({ status: 502, body: { error: 'assistant_unavailable' } });
    expect(problems).toEqual(['no_assistant_url']);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['the menu fails', { menu: () => Response.json({ result: { message: 'boom' }, success: false, statusCode: 500 }) }, 'menu_rejected'],
    ['the menu is not JSON', { menu: () => new Response('<html>', { status: 502 }) }, 'menu_rejected'],
    ['the menu has no list', { menu: () => Response.json({ result: {}, success: true, statusCode: 200 }) }, 'menu_rejected'],
    ['the menu does not answer', { menu: neverAnswers }, 'menu_failed'],
  ] as const)('answers 502 when %s', async (_name, handlers, problem) => {
    const { fetchImpl, calls } = fakeFetch(handlers);
    const { problems, report } = reporter();
    const result = await handleAssistantChat(input(), { fetchImpl, report, menuTimeoutMs: 50 });
    expect(result).toEqual({ status: 502, body: { error: 'assistant_unavailable' } });
    expect(problems).toEqual([problem]);
    expect(calls).toHaveLength(1);
  });

  it('answers 502 when the accepted token names no employee', async () => {
    const { fetchImpl } = fakeFetch();
    const { problems, report } = reporter();
    const result = await handleAssistantChat(input({ apiToken: token({ role_id: 'r' }) }), { fetchImpl, report });
    expect(result.status).toBe(502);
    expect(problems).toEqual(['token_unreadable']);
  });

  it('answers 400 when the assistant refuses the request (422)', async () => {
    const { fetchImpl } = fakeFetch({ assistant: () => Response.json({ detail: [{ msg: 'field required' }] }, { status: 422 }) });
    await expect(handleAssistantChat(input(), { fetchImpl })).resolves.toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
  });

  it.each([
    ['a server error', { assistant: () => Response.json({ detail: 'Internal Server Error at http://assistant.internal' }, { status: 500 }) }, 'assistant_failed'],
    ['a redirect', { assistant: () => new Response(null, { status: 302, headers: { Location: 'http://elsewhere' } }) }, 'assistant_failed'],
    ['a reply that is not JSON', { assistant: () => new Response('<html>gateway</html>', { status: 200 }) }, 'assistant_reply_invalid'],
    ['a reply without an answer', { assistant: () => Response.json({ session_id: SESSION, scope: 'allowed' }) }, 'assistant_reply_invalid'],
    ['an unknown scope', { assistant: () => Response.json({ session_id: SESSION, answer: 'x', scope: 'maybe' }) }, 'assistant_reply_invalid'],
    ['no answer in time', { assistant: (_body: Record<string, unknown>, init: RequestInit) => neverAnswers(init) }, 'assistant_timeout'],
  ] as const)('answers 502 for %s, without passing anything on', async (_name, handlers, problem) => {
    const { fetchImpl } = fakeFetch(handlers);
    const { problems, report } = reporter();
    const result = await handleAssistantChat(input(), { fetchImpl, report, assistantTimeoutMs: 50 });
    expect(result).toEqual({ status: 502, body: { error: 'assistant_unavailable' } });
    expect(problems).toEqual([problem]);
  });

  it('answers 502 when the assistant cannot be reached', async () => {
    const { fetchImpl } = fakeFetch();
    const { problems, report } = reporter();
    const result = await handleAssistantChat(input({ assistantUrl: 'http://127.0.0.1:9' }), { fetchImpl, report });
    expect(result).toEqual({ status: 502, body: { error: 'assistant_unavailable' } });
    expect(problems).toEqual(['assistant_unreachable']);
  });

  it('keeps a base path in CRM_ASSISTANT_URL', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return String(url).endsWith('/roles/get-role-privileges')
        ? Response.json(MENU)
        : Response.json({ session_id: SESSION, answer: 'ok', scope: 'allowed' });
    }) as typeof fetch;
    await handleAssistantChat(input({ assistantUrl: 'https://tools.internal/assistant/' }), { fetchImpl });
    expect(calls[1]).toBe('https://tools.internal/assistant/chat');
  });
});

describe('the chat route after modifications.md', () => {
  it('passes input_mode "voice" on to the assistant', async () => {
    const { fetchImpl, calls } = fakeFetch();
    const result = await handleAssistantChat(
      input({ body: { session_id: SESSION, message: 'How do I add a ticket?', ui_lang: 'en', input_mode: 'voice' } }),
      { fetchImpl },
    );
    expect(result.status).toBe(200);
    expect(JSON.parse(String(calls[1].init.body)).input_mode).toBe('voice');
  });

  it('sends exactly what it always did when the browser sends no input_mode', async () => {
    const { fetchImpl, calls } = fakeFetch();
    await handleAssistantChat(input(), { fetchImpl });
    expect(Object.keys(JSON.parse(String(calls[1].init.body))).sort()).toEqual(
      ['menu', 'message', 'session_id', 'ui_lang', 'user_id', 'user_name'],
    );
  });

  it.each(['speech', 'VOICE', '', 1, null])('refuses input_mode %j with 400, without asking anyone', async (mode) => {
    const { fetchImpl, calls } = fakeFetch();
    const result = await handleAssistantChat(
      input({ body: { session_id: SESSION, message: 'Hi', ui_lang: 'en', input_mode: mode } }),
      { fetchImpl },
    );
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(calls).toHaveLength(0);
  });

  it('passes the links through unchanged', async () => {
    const links = [
      { text: '**Invoices → Add Invoice**', href: '/invoices/create' },
      { text: '**الفواتير** ← **إنشاء فاتورة**', href: '/invoices/create' },
    ];
    const { fetchImpl } = fakeFetch({
      assistant: (body) => Response.json({ session_id: body.session_id, answer: 'Go to **Invoices → Add Invoice**.', scope: 'allowed', links }),
    });
    const result = await handleAssistantChat(input(), { fetchImpl });
    expect(result).toEqual({
      status: 200,
      body: { session_id: SESSION, answer: 'Go to **Invoices → Add Invoice**.', scope: 'allowed', links },
    });
  });

  it('drops only a link it can\'t read', async () => {
    const good = { text: '**Tickets**', href: '/tickets/add' };
    const { fetchImpl } = fakeFetch({
      assistant: (body) => Response.json({ session_id: body.session_id, answer: 'ok', scope: 'allowed', links: [good, { text: '**Units**' }] }),
    });
    const result = await handleAssistantChat(input(), { fetchImpl });
    expect(result).toEqual({ status: 200, body: { session_id: SESSION, answer: 'ok', scope: 'allowed', links: [good] } });
  });

  it.each([
    ['no links', undefined],
    ['links that are not a list', 'nope'],
    ['a link without an href', [{ text: '**Tickets**' }]],
  ])('answers with links: [] for %s, and keeps the answer', async (_name, links) => {
    const { fetchImpl } = fakeFetch({
      assistant: (body) => Response.json({ session_id: body.session_id, answer: 'ok', scope: 'allowed', links }),
    });
    const result = await handleAssistantChat(input(), { fetchImpl });
    expect(result).toEqual({ status: 200, body: { session_id: SESSION, answer: 'ok', scope: 'allowed', links: [] } });
  });
});

const AUDIO_MAX = 5 * 1024 * 1024;

function recording(size = 2048, type = 'audio/webm;codecs=opus', name = 'voice.webm'): File {
  return new File([new Uint8Array(size)], name, { type });
}

function transcribeForm(fields: Record<string, string | File | undefined> = {}): FormData {
  const values: Record<string, string | File | undefined> = {
    audio: recording(),
    session_id: SESSION,
    ui_lang: 'en',
    ...fields,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) form.append(key, value);
  }
  return form;
}

type TranscribeOverrides = Partial<Omit<TranscribeRouteInput, 'readForm'>> & {
  form?: FormData | null | 'too_large';
};

/** The route's input; `readForm` counts how often the body was read. */
function transcribeInput({ form = transcribeForm(), ...overrides }: TranscribeOverrides = {}) {
  const reads = { count: 0 };
  const value: TranscribeRouteInput & { reads: typeof reads } = {
    readForm: async () => {
      reads.count += 1;
      return form;
    },
    reads,
    apiBaseUrl: API,
  apiToken: EMPLOYEE_TOKEN,
    assistantUrl: ASSISTANT,
    ...overrides,
  };
  return value;
}

/** A fetch that answers the API's menu route and the assistant's /transcribe. */
function fakeTranscribeFetch({
  menu = () => Response.json(MENU),
  transcribe = () => Response.json({ text: 'How do I add a new ticket?' }),
  assistantUrl = ASSISTANT,
}: {
  menu?: (init: RequestInit) => Response | Promise<Response>;
  transcribe?: (form: FormData, init: RequestInit) => Response | Promise<Response>;
  assistantUrl?: string;
} = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    if (String(url) === `${API}/roles/get-role-privileges`) return menu(init);
    if (String(url) === `${assistantUrl}/transcribe`) return transcribe(init.body as FormData, init);
    throw new TypeError(`fetch failed: ${String(url)}`);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe('the transcription route', () => {
  it('passes the text through', async () => {
    const { fetchImpl } = fakeTranscribeFetch();
    await expect(handleAssistantTranscribe(transcribeInput(), { fetchImpl })).resolves.toEqual({
      status: 200,
      body: { text: 'How do I add a new ticket?' },
    });
  });

  it('passes an empty text through as "" (no speech heard)', async () => {
    const { fetchImpl } = fakeTranscribeFetch({ transcribe: () => Response.json({ text: '' }) });
    await expect(handleAssistantTranscribe(transcribeInput(), { fetchImpl })).resolves.toEqual({
      status: 200,
      body: { text: '' },
    });
  });

  it('checks the token with the API, then sends the recording unchanged with the employee from the session', async () => {
    const audio = recording(4096, 'audio/mp4', 'voice.mp4');
    const { fetchImpl, calls } = fakeTranscribeFetch();
    await handleAssistantTranscribe(
      transcribeInput({
        form: transcribeForm({ audio, ui_lang: 'ar', user_id: 'someone-else', user_name: 'Admin' }),
      }),
      { fetchImpl },
    );

    expect(calls[0].url).toBe(`${API}/roles/get-role-privileges`);
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${EMPLOYEE_TOKEN}`);

    expect(calls[1].url).toBe(`${ASSISTANT}/transcribe`);
    expect(calls[1].init.method).toBe('POST');
    const sent = calls[1].init.body as FormData;
    expect(sent.get('user_id')).toBe('1d1c6b52-0000-4000-8000-000000000042');
    expect(sent.get('user_name')).toBe('Sara Ahmed');
    expect(sent.get('session_id')).toBe(SESSION);
    expect(sent.get('ui_lang')).toBe('ar');
    expect(sent.has('menu')).toBe(false);
    const forwarded = sent.get('audio') as File;
    expect(forwarded.type).toBe('audio/mp4');
    expect(forwarded.name).toBe('voice.mp4');
    expect(new Uint8Array(await forwarded.arrayBuffer())).toEqual(new Uint8Array(await audio.arrayBuffer()));
  });

  it('answers 401 when nobody is signed in, without asking anyone or reading the recording', async () => {
    const { fetchImpl, calls } = fakeTranscribeFetch();
    const request = transcribeInput({ apiBaseUrl: null });
    const result = await handleAssistantTranscribe(request, { fetchImpl });
    expect(result).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(calls).toHaveLength(0);
    expect(request.reads.count).toBe(0);
  });

  it('answers 401 when the API no longer accepts the token, without reading the recording', async () => {
    const { fetchImpl, calls } = fakeTranscribeFetch({
      menu: () => Response.json({ result: { message: 'Unauthorized', message_code: 'AUTH_UNAUTHORIZED' }, success: false, statusCode: 401 }),
    });
    const request = transcribeInput();
    const result = await handleAssistantTranscribe(request, { fetchImpl });
    expect(result).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(calls).toHaveLength(1);
    // A forged Portal cookie can't make this server read an upload.
    expect(request.reads.count).toBe(0);
  });

  it('answers 403 when the API wants a new password first', async () => {
    const { fetchImpl } = fakeTranscribeFetch({
      menu: () => Response.json({ result: { message: 'x', message_code: 'AUTH_PASSWORD_CHANGE_REQUIRED' }, success: false, statusCode: 403 }, { status: 403 }),
    });
    await expect(handleAssistantTranscribe(transcribeInput(), { fetchImpl })).resolves.toEqual({
      status: 403,
      body: { error: 'password_change_required' },
    });
  });

  it.each([
    ['no form', null],
    ['no audio', transcribeForm({ audio: undefined })],
    ['empty audio', transcribeForm({ audio: recording(0) })],
    ['audio sent as text', transcribeForm({ audio: 'not a file' })],
    ['no session_id', transcribeForm({ session_id: undefined })],
    ['an empty session_id', transcribeForm({ session_id: '  ' })],
    ['a session_id with other characters', transcribeForm({ session_id: '../x' })],
    ['no ui_lang', transcribeForm({ ui_lang: undefined })],
    ['ui_lang fr', transcribeForm({ ui_lang: 'fr' })],
  ])('answers 400 for %s, without calling the assistant', async (_name, form) => {
    const { fetchImpl, calls } = fakeTranscribeFetch();
    const result = await handleAssistantTranscribe(transcribeInput({ form }), { fetchImpl });
    expect(result).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(calls.map((call) => call.url)).toEqual([`${API}/roles/get-role-privileges`]);
  });

  it('answers 400 when the body can\'t be read as a form', async () => {
    const { fetchImpl } = fakeTranscribeFetch();
    const request = transcribeInput();
    request.readForm = () => Promise.reject(new TypeError('bad multipart'));
    await expect(handleAssistantTranscribe(request, { fetchImpl })).resolves.toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
  });

  it.each([
    ['a recording over 5 MB', transcribeForm({ audio: recording(AUDIO_MAX + 1) })],
    ['a body over the route\'s limit', 'too_large' as const],
  ])('refuses %s with 413 before sending it to the assistant', async (_name, form) => {
    const { fetchImpl, calls } = fakeTranscribeFetch();
    const result = await handleAssistantTranscribe(transcribeInput({ form }), { fetchImpl });
    expect(result).toEqual({ status: 413, body: { error: 'too_large' } });
    expect(calls.map((call) => call.url)).toEqual([`${API}/roles/get-role-privileges`]);
  });

  it('accepts a recording of exactly 5 MB', async () => {
    const { fetchImpl } = fakeTranscribeFetch();
    const result = await handleAssistantTranscribe(
      transcribeInput({ form: transcribeForm({ audio: recording(AUDIO_MAX) }) }),
      { fetchImpl },
    );
    expect(result.status).toBe(200);
  });

  it.each([
    [413, { status: 413, body: { error: 'too_large' } }, 'transcription_too_large'],
    [415, { status: 400, body: { error: 'invalid_request' } }, 'transcription_refused'],
    [422, { status: 400, body: { error: 'invalid_request' } }, 'transcription_refused'],
    [503, { status: 502, body: { error: 'transcription_unavailable' } }, 'transcription_failed'],
    [500, { status: 502, body: { error: 'transcription_unavailable' } }, 'transcription_failed'],
    [302, { status: 502, body: { error: 'transcription_unavailable' } }, 'transcription_failed'],
  ] as const)('maps the assistant\'s %i, without passing its text on', async (status, expected, problem) => {
    const { fetchImpl } = fakeTranscribeFetch({
      transcribe: () => Response.json({ detail: 'Speech failed at http://assistant.internal:8000 (Traceback …)' }, { status }),
    });
    const { problems, report } = reporter();
    const result = await handleAssistantTranscribe(transcribeInput(), { fetchImpl, report });
    expect(result).toEqual(expected);
    expect(JSON.stringify(result)).not.toContain('assistant.internal');
    expect(problems).toEqual([problem]);
  });

  it.each([
    ['no answer in time', { transcribe: (_form: FormData, init: RequestInit) => neverAnswers(init) }, 'transcription_timeout'],
    ['a reply that is not JSON', { transcribe: () => new Response('<html>gateway</html>', { status: 200 }) }, 'transcription_reply_invalid'],
    ['a reply without text', { transcribe: () => Response.json({ transcript: 'x' }) }, 'transcription_reply_invalid'],
  ] as const)('answers 502 for %s', async (_name, handlers, problem) => {
    const { fetchImpl } = fakeTranscribeFetch(handlers);
    const { problems, report } = reporter();
    const result = await handleAssistantTranscribe(transcribeInput(), { fetchImpl, report, transcribeTimeoutMs: 50 });
    expect(result).toEqual({ status: 502, body: { error: 'transcription_unavailable' } });
    expect(problems).toEqual([problem]);
  });

  it('answers 502 when the assistant cannot be reached, or is not configured', async () => {
    const { fetchImpl } = fakeTranscribeFetch();
    const unreachable = reporter();
    await expect(
      handleAssistantTranscribe(transcribeInput({ assistantUrl: 'http://127.0.0.1:9' }), { fetchImpl, report: unreachable.report }),
    ).resolves.toEqual({ status: 502, body: { error: 'transcription_unavailable' } });
    expect(unreachable.problems).toEqual(['transcription_unreachable']);

    const missing = reporter();
    await expect(
      handleAssistantTranscribe(transcribeInput({ assistantUrl: null }), { fetchImpl, report: missing.report }),
    ).resolves.toEqual({ status: 502, body: { error: 'transcription_unavailable' } });
    expect(missing.problems).toEqual(['no_assistant_url']);
  });

  it('answers 502 without signing out when the API cookie does not reach this server', async () => {
    const { fetchImpl, calls } = fakeTranscribeFetch();
    const result = await handleAssistantTranscribe(transcribeInput({ apiToken: null }), { fetchImpl });
    expect(result).toEqual({ status: 502, body: { error: 'transcription_unavailable' } });
    expect(calls).toHaveLength(0);
  });

  it('calls /ai/transcribe when CRM_ASSISTANT_URL ends in /ai, as the chat calls /ai/chat', async () => {
    const base = 'https://tools.internal/ai';
    const { fetchImpl, calls } = fakeTranscribeFetch({ assistantUrl: base });
    const result = await handleAssistantTranscribe(transcribeInput({ assistantUrl: `${base}/` }), { fetchImpl });
    expect(result.status).toBe(200);
    expect(calls[1].url).toBe('https://tools.internal/ai/transcribe');
  });
});

describe('reading the accepted token', () => {
  it('takes the employee id and full name, or the user name', () => {
    expect(readAcceptedTokenClaims(EMPLOYEE_TOKEN)).toEqual({
      userId: '1d1c6b52-0000-4000-8000-000000000042',
      userName: 'Sara Ahmed',
    });
    expect(readAcceptedTokenClaims(token({ employee_id: 7, employee_name: '', user_name: 'sara' }))).toEqual({
      userId: '7',
      userName: 'sara',
    });
    expect(readAcceptedTokenClaims(token({ employee_id: 'e1' }))).toEqual({ userId: 'e1', userName: undefined });
  });

  it.each(['', 'not-a-token', 'a.!!!.c', token({ employee_id: '' })])('reads nothing from %j', (value) => {
    expect(readAcceptedTokenClaims(value)).toBeNull();
  });
});

describe('reading a recording\'s body', () => {
  function streamOf(...sizes: number[]) {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const size = sizes[pulled];
        pulled += 1;
        if (size === undefined) controller.close();
        else controller.enqueue(new Uint8Array(size).fill(pulled));
      },
      cancel() {
        cancelled = true;
      },
    }, { highWaterMark: 0 });
    return { stream, read: () => pulled, cancelled: () => cancelled };
  }

  it('reads a body within the limit, in order', async () => {
    const { stream } = streamOf(3, 2);
    expect(await readCappedBody(stream, '5', 10)).toEqual(new Uint8Array([1, 1, 1, 2, 2]));
    expect(await readCappedBody(null, null, 10)).toEqual(new Uint8Array());
  });

  it('refuses a body that says it is too long without reading it', async () => {
    const { stream, read } = streamOf(3);
    expect(await readCappedBody(stream, '11', 10)).toBeNull();
    expect(read()).toBe(0);
  });

  it('stops reading a body that turns out longer than it said, or said nothing', async () => {
    const lying = streamOf(6, 6, 6);
    expect(await readCappedBody(lying.stream, '5', 10)).toBeNull();
    expect(lying.cancelled()).toBe(true);
    expect(lying.read()).toBe(2);

    const chunked = streamOf(6, 6);
    expect(await readCappedBody(chunked.stream, null, 10)).toBeNull();
  });
});
