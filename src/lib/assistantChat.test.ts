import { describe, expect, it } from 'vitest';
import { normalizeAppPathname } from './currentUserPrivileges';
import {
  appendTranscript,
  assistantAnswerPlainText,
  assistantChatReducer,
  assistantLanguageOf,
  assistantStorageKey,
  checkAssistantMessage,
  clearAssistantChats,
  createAssistantId,
  formatVoiceTimer,
  initialAssistantChat,
  isAssistantPending,
  isSafeAssistantHref,
  parseAssistantAnswer,
  pickRecordingFormat,
  readAssistantLinks,
  recordingFileName,
  restoreAssistantChat,
  retryableEntry,
  serializeAssistantChat,
  type AnswerSegment,
  type AssistantChatAction,
  type AssistantChatState,
  type AssistantScope,
} from './assistantChat';

const SESSION = '6f1c2c1e-8f0b-4f7e-9a53-2f6a3f0f5d11';
const KEY = assistantStorageKey('employee-1');

function run(...actions: AssistantChatAction[]): AssistantChatState {
  return actions.reduce(assistantChatReducer, {
    ...initialAssistantChat,
    restoredFrom: KEY,
  });
}

const send = (id: string, text = 'How do I add a ticket?', sessionId = SESSION): AssistantChatAction => ({
  type: 'send',
  id,
  text,
  sessionId,
});
const reply = (userEntryId: string, answer = '1. Open **Tickets**.', scope: AssistantScope = 'allowed', sessionId = SESSION): AssistantChatAction => ({
  type: 'reply',
  id: `${userEntryId}-answer`,
  userEntryId,
  sessionId,
  answer,
  scope,
});
const fail = (userEntryId: string, sessionId = SESSION): AssistantChatAction => ({
  type: 'fail',
  id: `${userEntryId}-error`,
  userEntryId,
  sessionId,
});

describe('the chat state', () => {
  it('shows the message at once, waits, then adds the answer', () => {
    const waiting = run(send('u1'));
    expect(waiting.sessionId).toBe(SESSION);
    expect(waiting.entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'pending', inputMode: 'text' },
    ]);
    expect(isAssistantPending(waiting)).toBe(true);

    const answered = assistantChatReducer(waiting, reply('u1'));
    expect(isAssistantPending(answered)).toBe(false);
    expect(answered.entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'sent', inputMode: 'text' },
      { id: 'u1-answer', role: 'assistant', text: '1. Open **Tickets**.', scope: 'allowed', links: [] },
    ]);
    expect(answered.announceId).toBe('u1-answer');
  });

  it('takes one message at a time', () => {
    const state = run(send('u1'), send('u2'));
    expect(state.entries.map((entry) => entry.id)).toEqual(['u1']);
  });

  it('keeps the chat id for the next messages', () => {
    const state = run(send('u1'), reply('u1'), send('u2', 'And edit it?', 'another-id'));
    expect(state.entries).toHaveLength(2);
    expect(run(send('u1'), reply('u1'), send('u2', 'And edit it?')).entries).toHaveLength(3);
  });

  it.each(['partial', 'not_allowed', 'off_topic'] as const)('shows a %s answer as an answer', (scope) => {
    const state = run(send('u1'), reply('u1', 'You cannot open that screen.', scope));
    expect(state.entries[1]).toMatchObject({ role: 'assistant', scope });
  });

  it('shows the assistant\'s own error text as a failure that can be retried', () => {
    const state = run(send('u1'), reply('u1', 'Something went wrong. Please try again.', 'error'));
    expect(state.entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'failed', inputMode: 'text' },
      {
        id: 'u1-answer',
        role: 'error',
        failure: 'assistant_error',
        text: 'Something went wrong. Please try again.',
        retryOf: 'u1',
      },
    ]);
    expect(retryableEntry(state)?.id).toBe('u1');
  });

  it('treats an empty answer as unavailable', () => {
    const state = run(send('u1'), reply('u1', '   '));
    expect(state.entries[1]).toMatchObject({ role: 'error', failure: 'unavailable', text: null });
  });

  it('retries the failed message with the same chat id, and removes its error', () => {
    const failed = run(send('u1'), fail('u1'));
    expect(failed.entries[1]).toMatchObject({ role: 'error', failure: 'unavailable', retryOf: 'u1' });

    const retrying = assistantChatReducer(failed, { type: 'retry', userEntryId: 'u1' });
    expect(retrying.sessionId).toBe(SESSION);
    expect(retrying.entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'pending', inputMode: 'text' },
    ]);
    expect(assistantChatReducer(retrying, reply('u1')).entries).toHaveLength(2);
  });

  it('offers Try again only on the last failure', () => {
    const state = run(send('u1'), fail('u1'), send('u2', 'Another question'), reply('u2'));
    expect(retryableEntry(state)).toBeNull();
    expect(assistantChatReducer(state, { type: 'retry', userEntryId: 'u1' })).toBe(state);
  });

  it('starts a new chat without its messages or id, and ignores the old chat\'s late answer', () => {
    const replaced = run(send('u1'), { type: 'new-chat' });
    expect(replaced.sessionId).toBeNull();
    expect(replaced.entries).toEqual([]);
    expect(assistantChatReducer(replaced, reply('u1'))).toBe(replaced);
    expect(assistantChatReducer(replaced, fail('u1'))).toBe(replaced);
  });

  it('ignores an answer for a message that is not waiting', () => {
    const answered = run(send('u1'), reply('u1'));
    expect(assistantChatReducer(answered, reply('u1', 'again'))).toBe(answered);
  });

  it('opens and closes', () => {
    expect(run({ type: 'open' }).open).toBe(true);
    expect(run({ type: 'open' }, { type: 'close' }).open).toBe(false);
  });
});

describe('keeping the chat in sessionStorage', () => {
  it('restores what was saved', () => {
    const state = run({ type: 'open' }, send('u1'), reply('u1'));
    expect(restoreAssistantChat(serializeAssistantChat(state))).toEqual({
      sessionId: SESSION,
      open: true,
      entries: state.entries,
    });
  });

  it('brings back a message that was waiting as failed, ready to retry', () => {
    const restored = restoreAssistantChat(serializeAssistantChat(run(send('u1'))));
    expect(restored.entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'failed', inputMode: 'text' },
      { id: 'u1:interrupted', role: 'error', failure: 'unavailable', text: null, retryOf: 'u1' },
    ]);
    const state = assistantChatReducer(initialAssistantChat, { type: 'restore', key: KEY, chat: restored });
    expect(state.restoredFrom).toBe(KEY);
    expect(state.announceId).toBeNull();
    expect(retryableEntry(state)?.id).toBe('u1');
  });

  it.each([
    ['nothing', null],
    ['broken JSON', '{"v":1,'],
    ['another version', JSON.stringify({ v: 2, sessionId: SESSION, open: true, entries: [] })],
    ['a wrong shape', JSON.stringify({ v: 1, sessionId: SESSION, open: true, entries: [{ id: 'x', role: 'system', text: 'hi' }] })],
  ])('starts empty from %s', (_name, raw) => {
    expect(restoreAssistantChat(raw)).toEqual({ sessionId: null, entries: [], open: false });
  });

  it('keeps chats apart per employee and drops other employees\' chats', () => {
    expect(assistantStorageKey('a')).not.toBe(assistantStorageKey('b'));
    const store = new Map<string, string>([
      [assistantStorageKey('a'), '{}'],
      [assistantStorageKey('b'), '{}'],
      ['ticket-create-unit', '{"id":1}'],
    ]);
    const storage = {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    clearAssistantChats(storage, assistantStorageKey('b'));
    expect([...store.keys()]).toEqual([assistantStorageKey('b'), 'ticket-create-unit']);

    clearAssistantChats(storage);
    expect([...store.keys()]).toEqual(['ticket-create-unit']);
  });
});

describe('answers', () => {
  it('keeps line breaks and shows **bold** as bold', () => {
    expect(parseAssistantAnswer('1. Open **Tickets** > **Add Ticket**.\n2. Save.')).toEqual([
      [
        { text: '1. Open ', bold: false },
        { text: 'Tickets', bold: true },
        { text: ' > ', bold: false },
        { text: 'Add Ticket', bold: true },
        { text: '.', bold: false },
      ],
      [{ text: '2. Save.', bold: false }],
    ]);
  });

  it('leaves HTML as text and an unpaired ** as written', () => {
    expect(parseAssistantAnswer('<img src=x onerror=alert(1)> **open')).toEqual([
      [{ text: '<img src=x onerror=alert(1)> **open', bold: false }],
    ]);
  });

  it('never runs bold across lines, and keeps empty lines', () => {
    expect(parseAssistantAnswer('**one\ntwo**\n\nend')).toEqual([
      [{ text: '**one', bold: false }],
      [{ text: 'two**', bold: false }],
      [],
      [{ text: 'end', bold: false }],
    ]);
  });

  it('reads out an answer without its marks', () => {
    expect(assistantAnswerPlainText('Open **Tickets**.\r\nSave.')).toBe('Open Tickets.\nSave.');
  });
});

describe('messages and ids', () => {
  it('checks a message after trimming it', () => {
    expect(checkAssistantMessage('  hi  ')).toEqual({ text: 'hi', problem: null });
    expect(checkAssistantMessage(' \n ').problem).toBe('empty');
    expect(checkAssistantMessage('x'.repeat(2000)).problem).toBeNull();
    expect(checkAssistantMessage(`  ${'x'.repeat(2000)}  `).problem).toBeNull();
    expect(checkAssistantMessage('x'.repeat(2001)).problem).toBe('too_long');
  });

  it('sends the CRM language as en or ar', () => {
    expect(assistantLanguageOf('ar')).toBe('ar');
    expect(assistantLanguageOf('en')).toBe('en');
  });

  it('makes v4 UUIDs', () => {
    expect(createAssistantId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

/** Each line as its pieces: plain text, or `[href, text]` for one whole link. */
function linkedLines(lines: AnswerSegment[][]) {
  return lines.map((segments) => {
    const pieces: (string | [string, string])[] = [];
    segments.forEach((segment, index) => {
      const previous = segments[index - 1];
      const shown = segment.bold ? `<b>${segment.text}</b>` : segment.text;
      const last = pieces.at(-1);
      if (segment.link && previous?.link?.id === segment.link.id && Array.isArray(last)) {
        last[1] += shown;
      } else if (segment.link) {
        pieces.push([segment.link.href, shown]);
      } else {
        pieces.push(shown);
      }
    });
    return pieces;
  });
}

describe('page links in answers (modifications.md, modification 2)', () => {
  it('links an English path in one bold span, keeping the bold and dropping the **', () => {
    const answer = '1. Go to **Invoices → Add Invoice**.\n2. Search the **Unit Number** and click the unit row.';
    const lines = parseAssistantAnswer(answer, [{ text: '**Invoices → Add Invoice**', href: '/invoices/create' }]);
    expect(linkedLines(lines)).toEqual([
      ['1. Go to ', ['/invoices/create', '<b>Invoices → Add Invoice</b>'], '.'],
      ['2. Search the ', '<b>Unit Number</b>', ' and click the unit row.'],
    ]);
    expect(JSON.stringify(lines)).not.toContain('**');
  });

  it('links an Arabic path of two bold spans and ←, arrow included, as one link', () => {
    const text = '**الفواتير** ← **إنشاء فاتورة**';
    const lines = parseAssistantAnswer(`1. ادخل ${text}، دوّر على الوحدة واختارها.`, [{ text, href: '/invoices/create' }]);
    expect(linkedLines(lines)).toEqual([
      ['1. ادخل ', ['/invoices/create', '<b>الفواتير</b> ← <b>إنشاء فاتورة</b>'], '، دوّر على الوحدة واختارها.'],
    ]);
  });

  it('links a plain path without bold, also inside a bold span', () => {
    expect(linkedLines(parseAssistantAnswer('Open Imports → Import History.', [{ text: 'Imports → Import History', href: '/imports/history' }]))).toEqual([
      ['Open ', ['/imports/history', 'Imports → Import History'], '.'],
    ]);
    expect(linkedLines(parseAssistantAnswer('**Open Imports → Import History**', [{ text: 'Imports → Import History', href: '/imports/history' }]))).toEqual([
      ['<b>Open </b>', ['/imports/history', '<b>Imports → Import History</b>']],
    ]);
  });

  it('links every occurrence, each as its own link', () => {
    const lines = parseAssistantAnswer('Open **Tickets**.\nBack in **Tickets**, search.', [{ text: '**Tickets**', href: '/tickets/search' }]);
    expect(linkedLines(lines)).toEqual([
      ['Open ', ['/tickets/search', '<b>Tickets</b>'], '.'],
      ['Back in ', ['/tickets/search', '<b>Tickets</b>'], ', search.'],
    ]);
    const ids = lines.flat().flatMap((segment) => (segment.link ? [segment.link.id] : []));
    expect(new Set(ids).size).toBe(2);
  });

  it('matches longer texts first and never overlaps them', () => {
    const lines = parseAssistantAnswer('Go to **Invoices → Add Invoice**, not **Invoices**.', [
      { text: '**Invoices**', href: '/invoices/search' },
      { text: '**Invoices → Add Invoice**', href: '/invoices/create' },
    ]);
    expect(linkedLines(lines)).toEqual([
      ['Go to ', ['/invoices/create', '<b>Invoices → Add Invoice</b>'], ', not ', ['/invoices/search', '<b>Invoices</b>'], '.'],
    ]);
  });

  it.each([
    ['another host', '//evil.example/x'],
    ['a backslash host', '/\\evil.example'],
    ['http', 'http://evil.example'],
    ['javascript', 'javascript:alert(1)'],
    ['a relative path', 'invoices/create'],
    ['an empty href', ''],
    ['a space', '/invoices create'],
    ['a .. segment', '/../api/media'],
    ['a . segment', '/./invoices'],
    ['an encoded ..', '/%2e%2e/api/media'],
    ['an encoded /', '/%2Fevil.example'],
  ])('shows the text without a link for %s', (_name, href) => {
    const answer = 'Go to **Invoices**.';
    expect(parseAssistantAnswer(answer, [{ text: '**Invoices**', href }])).toEqual(parseAssistantAnswer(answer));
  });

  it('ignores a text the answer does not contain, and links that are not links', () => {
    const answer = 'Go to **Invoices**.';
    expect(parseAssistantAnswer(answer, [{ text: '**Tickets**', href: '/tickets/add' }])).toEqual(parseAssistantAnswer(answer));
    expect(parseAssistantAnswer(answer, [{ text: '', href: '/x' }])).toEqual(parseAssistantAnswer(answer));
    expect(parseAssistantAnswer(answer, [null as unknown as { text: string; href: string }])).toEqual(parseAssistantAnswer(answer));
  });

  it('renders exactly as before without links', () => {
    expect(parseAssistantAnswer('Open **Tickets**.\nSave.', [])).toEqual([
      [{ text: 'Open ', bold: false }, { text: 'Tickets', bold: true }, { text: '.', bold: false }],
      [{ text: 'Save.', bold: false }],
    ]);
  });

  it('keeps HTML in a linked answer as text', () => {
    const lines = parseAssistantAnswer('<b onclick=x>**Tickets**</b>', [{ text: '**Tickets**', href: '/tickets/add' }]);
    expect(linkedLines(lines)).toEqual([['<b onclick=x>', ['/tickets/add', '<b>Tickets</b>'], '</b>']]);
  });

  it('accepts only single-/ paths, and never prefixes the locale twice', () => {
    expect(isSafeAssistantHref('/invoices/create')).toBe(true);
    expect(isSafeAssistantHref('/')).toBe(true);
    expect(isSafeAssistantHref('/tickets/search?status=open')).toBe(true);
    expect(isSafeAssistantHref('//x')).toBe(false);
    expect(isSafeAssistantHref('/\\x')).toBe(false);
    expect(isSafeAssistantHref('/a\nb')).toBe(false);
    expect(isSafeAssistantHref('/tickets/search?q=../x')).toBe(true);
    expect(isSafeAssistantHref('/a..b/c')).toBe(true);
    // The address Link gets (the app's own helper): no stray locale.
    expect(normalizeAppPathname('/invoices/create')).toBe('/invoices/create');
    expect(normalizeAppPathname('/en/invoices/create')).toBe('/invoices/create');
    expect(normalizeAppPathname('/ar')).toBe('/');
    expect(normalizeAppPathname('/arrivals')).toBe('/arrivals');
  });

  it('reads links one by one, dropping only the unreadable ones', () => {
    const good = { text: '**Tickets**', href: '/tickets/add' };
    expect(readAssistantLinks([good, { text: '**Units**' }, 'x', null, { ...good, extra: 1 }])).toEqual([good, good]);
    expect(readAssistantLinks(undefined)).toEqual([]);
    expect(readAssistantLinks('broken')).toEqual([]);
  });
});

describe('voice input and links in the chat state', () => {
  it('gives a chat its id when the first recording comes before the first message', () => {
    const started = run({ type: 'begin-session', sessionId: 'voice-session' });
    expect(started.sessionId).toBe('voice-session');
    expect(run({ type: 'begin-session', sessionId: 'voice-session' }, send('u1', 'Hi', 'voice-session')).entries).toHaveLength(1);
    // An existing chat keeps its id.
    expect(run(send('u1'), { type: 'begin-session', sessionId: 'other' }).sessionId).toBe(SESSION);
    // It is stored, and comes back after a refresh.
    expect(restoreAssistantChat(serializeAssistantChat(started)).sessionId).toBe('voice-session');
  });

  it('keeps a spoken message\'s input mode for Try again, also after a refresh', () => {
    const failed = run({ type: 'send', id: 'u1', text: 'Hi', sessionId: SESSION, inputMode: 'voice' }, fail('u1'));
    expect(retryableEntry(failed)?.inputMode).toBe('voice');
    const restored = restoreAssistantChat(serializeAssistantChat(failed));
    const state = assistantChatReducer(initialAssistantChat, { type: 'restore', key: KEY, chat: restored });
    expect(retryableEntry(state)?.inputMode).toBe('voice');
  });

  it('keeps an answer\'s links through a refresh', () => {
    const links = [{ text: '**Invoices → Add Invoice**', href: '/invoices/create' }];
    const state = run(send('u1'), { ...reply('u1', 'Go to **Invoices → Add Invoice**.'), links } as AssistantChatAction);
    expect(state.entries[1]).toMatchObject({ role: 'assistant', links });
    expect(restoreAssistantChat(serializeAssistantChat(state)).entries[1]).toMatchObject({ links });
  });

  it('restores a chat saved before voice input and links', () => {
    const old = JSON.stringify({
      v: 1,
      sessionId: SESSION,
      open: true,
      entries: [
        { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'sent' },
        { id: 'a1', role: 'assistant', text: '1. Open **Tickets**.', scope: 'allowed' },
        { id: 'a2', role: 'assistant', text: 'x', scope: 'allowed', links: 'broken' },
      ],
    });
    expect(restoreAssistantChat(old).entries).toEqual([
      { id: 'u1', role: 'user', text: 'How do I add a ticket?', status: 'sent', inputMode: 'text' },
      { id: 'a1', role: 'assistant', text: '1. Open **Tickets**.', scope: 'allowed', links: [] },
      { id: 'a2', role: 'assistant', text: 'x', scope: 'allowed', links: [] },
    ]);
  });
});

describe('voice input helpers', () => {
  it('puts a transcript after the text already in the box, with one space', () => {
    expect(appendTranscript('', 'How do I add a ticket?')).toBe('How do I add a ticket?');
    expect(appendTranscript('   ', 'Hi')).toBe('Hi');
    expect(appendTranscript('First,', 'then this')).toBe('First, then this');
    expect(appendTranscript('First, ', 'then this')).toBe('First, then this');
    expect(appendTranscript('Line\n', 'next')).toBe('Line\nnext');
    expect(appendTranscript('Keep', '   ')).toBe('Keep');
  });

  it('picks the first format the browser records, with a matching file name', () => {
    expect(pickRecordingFormat(() => true)).toEqual({ mimeType: 'audio/webm;codecs=opus', fileName: 'voice.webm' });
    expect(pickRecordingFormat((type) => type === 'audio/mp4')).toEqual({ mimeType: 'audio/mp4', fileName: 'voice.mp4' });
    expect(pickRecordingFormat((type) => type.startsWith('audio/ogg'))).toEqual({ mimeType: 'audio/ogg;codecs=opus', fileName: 'voice.ogg' });
    expect(pickRecordingFormat(() => false)).toBeNull();
    expect(pickRecordingFormat(() => { throw new Error('no'); })).toBeNull();
  });

  it('names a recording after its type', () => {
    expect(recordingFileName('audio/webm;codecs=opus')).toBe('voice.webm');
    expect(recordingFileName('audio/mp4;codecs=mp4a.40.2')).toBe('voice.mp4');
    expect(recordingFileName('audio/ogg; codecs=opus')).toBe('voice.ogg');
    expect(recordingFileName('')).toBe('voice.webm');
  });

  it('shows the timer from 0:00 to 1:00', () => {
    expect(formatVoiceTimer(0)).toBe('0:00');
    expect(formatVoiceTimer(9_999)).toBe('0:09');
    expect(formatVoiceTimer(59_999)).toBe('0:59');
    expect(formatVoiceTimer(60_000)).toBe('1:00');
    expect(formatVoiceTimer(75_000)).toBe('1:00');
    expect(formatVoiceTimer(-5)).toBe('0:00');
  });
});
