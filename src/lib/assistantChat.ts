import { z } from 'zod';

/**
 * The CRM assistant chat (`src/components/assistant/`): its state, how it is
 * kept in `sessionStorage`, and how an answer is shown. Pure, so it is tested
 * without a browser. The spec is the assistant's
 * `ability-crm-assistant/docs/frontend/assistant-chat-spec.md`, changed by its
 * `docs/frontend/modifications.md` (voice input, page links), which wins; the
 * browser talks only to this app's `POST /api/assistant/chat` and
 * `POST /api/assistant/transcribe` (`src/lib/assistantProxy.ts`).
 *
 * Employees have no chat history: a chat lives as long as the browser tab, in
 * `sessionStorage` under the employee's id, and logout clears it.
 */

/** The assistant service's limit, after trimming. */
export const ASSISTANT_MESSAGE_MAX = 2000;
/** From this length on, the input shows how many characters are left. */
export const ASSISTANT_COUNTER_FROM = 1800;
export const ASSISTANT_STORAGE_PREFIX = 'crm-assistant:';

export const ASSISTANT_SCOPES = [
  'allowed',
  'partial',
  'not_allowed',
  'off_topic',
  'error',
] as const;
export type AssistantScope = (typeof ASSISTANT_SCOPES)[number];
export type AssistantLanguage = 'en' | 'ar';

/** Typed, or spoken into the mic (and maybe edited) before Send. */
export const ASSISTANT_INPUT_MODES = ['text', 'voice'] as const;
export type AssistantInputMode = (typeof ASSISTANT_INPUT_MODES)[number];

/**
 * A CRM page an answer names: `text` is an exact piece of the answer (its
 * `**` included), `href` the page's address in the employee's own menu,
 * without the locale.
 */
export type AssistantLink = { text: string; href: string };

/** A recording stops by itself after a minute. */
export const ASSISTANT_VOICE_MAX_MS = 60_000;
/** The assistant's limit for one recording. */
export const ASSISTANT_AUDIO_MAX_BYTES = 5 * 1024 * 1024;
/**
 * Plenty for speech, and a minute stays near 360 KB: well under the 5 MB
 * limit and a reverse proxy's common 1 MB default. Browsers default higher.
 */
export const ASSISTANT_VOICE_BITS_PER_SECOND = 48_000;

const linkSchema = z.object({ text: z.string().min(1), href: z.string().min(1) });

/**
 * The usable links of a reply or a saved message: a list of `{ text, href }`,
 * other fields left out. One unreadable item is dropped on its own; anything
 * that isn't a list (an older assistant, a message saved before links) is none.
 */
export function readAssistantLinks(value: unknown): AssistantLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const link = linkSchema.safeParse(item);
    return link.success ? [link.data] : [];
  });
}

/**
 * Why a message got no answer: the assistant couldn't be asked or didn't
 * answer (`unavailable`), or it answered with its own error text
 * (`assistant_error`, `scope: "error"`).
 */
export type AssistantFailure = 'unavailable' | 'assistant_error';

export type AssistantUserEntry = {
  id: string;
  role: 'user';
  text: string;
  status: 'pending' | 'sent' | 'failed';
  /** Kept so Try again sends the message as it was first sent. */
  inputMode: AssistantInputMode;
};
export type AssistantAnswerEntry = {
  id: string;
  role: 'assistant';
  text: string;
  scope: AssistantScope;
  links: AssistantLink[];
};
export type AssistantErrorEntry = {
  id: string;
  role: 'error';
  failure: AssistantFailure;
  /** The assistant's own text, for `assistant_error`. */
  text: string | null;
  /** The user message that Try again sends again. */
  retryOf: string;
};
export type AssistantEntry =
  | AssistantUserEntry
  | AssistantAnswerEntry
  | AssistantErrorEntry;

export type AssistantChatState = {
  /**
   * Made when the chat's first message or first recording is sent, whichever
   * comes first; null for a new chat.
   */
  sessionId: string | null;
  entries: AssistantEntry[];
  open: boolean;
  /** The storage key the state was restored from; nothing is saved before. */
  restoredFrom: string | null;
  /** The answer or error that just arrived, for screen readers. */
  announceId: string | null;
};

export const initialAssistantChat: AssistantChatState = {
  sessionId: null,
  entries: [],
  open: false,
  restoredFrom: null,
  announceId: null,
};

export type AssistantChatAction =
  | { type: 'restore'; key: string; chat: StoredAssistantChat }
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'begin-session'; sessionId: string }
  | {
      type: 'send';
      id: string;
      text: string;
      sessionId: string;
      /** `text` when left out. */
      inputMode?: AssistantInputMode;
    }
  | {
      type: 'reply';
      id: string;
      userEntryId: string;
      sessionId: string;
      answer: string;
      scope: AssistantScope;
      /** None when left out. */
      links?: AssistantLink[];
    }
  | {
      type: 'fail';
      id: string;
      userEntryId: string;
      sessionId: string;
    }
  | { type: 'retry'; userEntryId: string }
  | { type: 'new-chat' };

export function isAssistantPending(state: AssistantChatState): boolean {
  return state.entries.some(
    (entry) => entry.role === 'user' && entry.status === 'pending',
  );
}

/** The failed message Try again can send: only the last one, so the order stays. */
export function retryableEntry(
  state: AssistantChatState,
): AssistantUserEntry | null {
  const last = state.entries.at(-1);
  if (!last || last.role !== 'error' || isAssistantPending(state)) return null;
  const entry = state.entries.find((item) => item.id === last.retryOf);
  return entry?.role === 'user' && entry.status === 'failed' ? entry : null;
}

export function assistantChatReducer(
  state: AssistantChatState,
  action: AssistantChatAction,
): AssistantChatState {
  switch (action.type) {
    case 'restore':
      return {
        ...action.chat,
        restoredFrom: action.key,
        announceId: null,
      };
    case 'open':
      return state.open ? state : { ...state, open: true };
    case 'close':
      return state.open ? { ...state, open: false } : state;
    case 'begin-session':
      // A recording sent before the chat's first message: the chat gets its id
      // now, and the message that follows uses it.
      return state.sessionId === null
        ? { ...state, sessionId: action.sessionId }
        : state;
    case 'send': {
      if (isAssistantPending(state)) return state;
      if (state.sessionId !== null && state.sessionId !== action.sessionId) {
        return state;
      }
      return {
        ...state,
        sessionId: action.sessionId,
        entries: [
          ...state.entries,
          {
            id: action.id,
            role: 'user',
            text: action.text,
            status: 'pending',
            inputMode: action.inputMode ?? 'text',
          },
        ],
      };
    }
    case 'reply':
    case 'fail': {
      // A reply for a chat the employee has since replaced, or for a message
      // that is no longer waiting, is stale.
      if (state.sessionId !== action.sessionId) return state;
      const waiting = state.entries.find(
        (entry) =>
          entry.id === action.userEntryId &&
          entry.role === 'user' &&
          entry.status === 'pending',
      );
      if (!waiting) return state;

      const answered =
        action.type === 'reply' &&
        action.scope !== 'error' &&
        action.answer.trim() !== '';
      const entries = state.entries.map((entry) =>
        entry.id === action.userEntryId && entry.role === 'user'
          ? { ...entry, status: answered ? ('sent' as const) : ('failed' as const) }
          : entry,
      );

      let added: AssistantEntry;
      if (action.type === 'reply' && answered) {
        added = {
          id: action.id,
          role: 'assistant',
          text: action.answer,
          scope: action.scope,
          links: action.links ?? [],
        };
      } else if (action.type === 'reply' && action.answer.trim() !== '') {
        added = {
          id: action.id,
          role: 'error',
          failure: 'assistant_error',
          text: action.answer,
          retryOf: action.userEntryId,
        };
      } else {
        added = {
          id: action.id,
          role: 'error',
          failure: 'unavailable',
          text: null,
          retryOf: action.userEntryId,
        };
      }

      return {
        ...state,
        entries: [...entries, added],
        announceId: action.id,
      };
    }
    case 'retry': {
      const entry = retryableEntry(state);
      if (!entry || entry.id !== action.userEntryId) return state;
      return {
        ...state,
        entries: state.entries
          .filter(
            (item) => !(item.role === 'error' && item.retryOf === entry.id),
          )
          .map((item) =>
            item.id === entry.id ? { ...entry, status: 'pending' as const } : item,
          ),
        announceId: null,
      };
    }
    case 'new-chat':
      return {
        ...state,
        sessionId: null,
        entries: [],
        announceId: null,
      };
  }
}

export function assistantLanguageOf(locale: string): AssistantLanguage {
  return locale === 'ar' ? 'ar' : 'en';
}

export type AssistantMessageCheck =
  | { text: string; problem: null }
  | { text: string; problem: 'empty' | 'too_long' };

/** The text that will be sent (trimmed) and whether it can be. */
export function checkAssistantMessage(raw: string): AssistantMessageCheck {
  const text = raw.trim();
  if (!text) return { text, problem: 'empty' };
  if (text.length > ASSISTANT_MESSAGE_MAX) return { text, problem: 'too_long' };
  return { text, problem: null };
}

// ---------------------------------------------------------------------------
// sessionStorage

const STORAGE_VERSION = 1;

// `inputMode` and `links` came later (modifications.md): a message saved
// before them is typed and has no links, and still restores.
const storedEntrySchema = z.discriminatedUnion('role', [
  z.object({
    id: z.string().min(1),
    role: z.literal('user'),
    text: z.string(),
    status: z.enum(['pending', 'sent', 'failed']),
    inputMode: z.enum(ASSISTANT_INPUT_MODES).catch('text'),
  }),
  z.object({
    id: z.string().min(1),
    role: z.literal('assistant'),
    text: z.string(),
    scope: z.enum(ASSISTANT_SCOPES),
    links: z.unknown().optional().transform(readAssistantLinks),
  }),
  z.object({
    id: z.string().min(1),
    role: z.literal('error'),
    failure: z.enum(['unavailable', 'assistant_error']),
    text: z.string().nullable(),
    retryOf: z.string().min(1),
  }),
]);

const storedChatSchema = z.object({
  v: z.literal(STORAGE_VERSION),
  sessionId: z.string().min(1).nullable(),
  open: z.boolean(),
  entries: z.array(storedEntrySchema),
});

export type StoredAssistantChat = Pick<
  AssistantChatState,
  'sessionId' | 'entries' | 'open'
>;

const emptyStoredChat: StoredAssistantChat = {
  sessionId: null,
  entries: [],
  open: false,
};

export function assistantStorageKey(employeeId: string): string {
  return `${ASSISTANT_STORAGE_PREFIX}${employeeId}`;
}

export function serializeAssistantChat(state: AssistantChatState): string {
  return JSON.stringify({
    v: STORAGE_VERSION,
    sessionId: state.sessionId,
    open: state.open,
    entries: state.entries,
  });
}

/**
 * The chat saved under a key, or an empty one when there is none or it can't
 * be read. A message that was waiting for its answer when the page was left
 * comes back as failed, so it can be sent again.
 */
export function restoreAssistantChat(raw: string | null): StoredAssistantChat {
  if (!raw) return emptyStoredChat;

  let parsed: z.infer<typeof storedChatSchema>;
  try {
    const result = storedChatSchema.safeParse(JSON.parse(raw));
    if (!result.success) return emptyStoredChat;
    parsed = result.data;
  } catch {
    return emptyStoredChat;
  }

  const entries: AssistantEntry[] = [];
  for (const entry of parsed.entries) {
    if (entry.role === 'user' && entry.status === 'pending') {
      entries.push({ ...entry, status: 'failed' });
      entries.push({
        id: `${entry.id}:interrupted`,
        role: 'error',
        failure: 'unavailable',
        text: null,
        retryOf: entry.id,
      });
    } else {
      entries.push(entry);
    }
  }

  return {
    // A chat without a session id has never been sent, so it has no messages.
    sessionId: parsed.sessionId,
    entries: parsed.sessionId ? entries : [],
    open: parsed.open,
  };
}

type KeyedStorage = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/** Removes every saved assistant chat except `keepKey`'s. */
export function clearAssistantChats(storage: KeyedStorage, keepKey?: string) {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(ASSISTANT_STORAGE_PREFIX) && key !== keepKey) {
      keys.push(key);
    }
  }
  keys.forEach((key) => storage.removeItem(key));
}

/** `window.sessionStorage`, or null where it can't be used (blocked, server). */
export function browserSessionStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Answers

export type AnswerSegment = {
  text: string;
  bold: boolean;
  /**
   * Set when the segment is part of a page link. Consecutive segments with the
   * same `id` are one link (a path of several bold parts, arrows included).
   */
  link?: { id: number; href: string };
};

/**
 * A link's address is used only when it is a page path inside this app: one
 * `/`, then no second `/` or `\` (both make a link to another host), no
 * spaces or control characters, no `.` or `..` segment (which would climb out
 * of the locale, to `/api/...`), and no encoded `/`, `\` or `.`. Anything else
 * (`//host`, `http:`, `javascript:`, an empty value) is shown as plain text.
 */
export function isSafeAssistantHref(href: string): boolean {
  if (!/^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/.test(href)) return false;
  if (/%(?:2f|5c|2e)/i.test(href)) return false;
  const path = href.split(/[?#]/, 1)[0];
  return path.split('/').every((segment) => segment !== '.' && segment !== '..');
}

type LinkRange = { start: number; end: number; id: number; href: string };

/**
 * Where each link's text appears in the answer: every occurrence, longer texts
 * first, never overlapping another, never across a line break. A link with an
 * unsafe address, or a text the answer doesn't contain, gives none.
 */
function findLinkRanges(text: string, links: readonly AssistantLink[]): LinkRange[] {
  const usable = links
    .filter(
      (link) =>
        typeof link?.text === 'string' &&
        typeof link?.href === 'string' &&
        link.text.length > 0 &&
        !/[\r\n]/.test(link.text) &&
        isSafeAssistantHref(link.href),
    )
    .sort((a, b) => b.text.length - a.text.length);

  const ranges: LinkRange[] = [];
  for (const link of usable) {
    let from = 0;
    for (;;) {
      const start = text.indexOf(link.text, from);
      if (start === -1) break;
      const end = start + link.text.length;
      if (!ranges.some((range) => start < range.end && range.start < end)) {
        ranges.push({ start, end, id: 0, href: link.href });
      }
      from = start + 1;
    }
  }
  return ranges
    .sort((a, b) => a.start - b.start)
    .map((range, id) => ({ ...range, id }));
}

/**
 * An answer as lines of plain and bold text. The assistant writes plain text
 * with line breaks and `**bold**`; nothing in it is HTML, and it is shown as
 * text. A `**` without its closing pair stays as written, and bold never
 * crosses a line.
 *
 * With `links`, every place a link's text appears is marked as that link,
 * whether the text is one bold span, several with arrows between them, or
 * plain words. The `**` around a linked bold span disappear as everywhere.
 */
export function parseAssistantAnswer(
  text: string,
  links: readonly AssistantLink[] = [],
): AnswerSegment[][] {
  const ranges = links.length ? findLinkRanges(text, links) : [];
  const lines: AnswerSegment[][] = [];
  const linePattern = /\r?\n/g;
  let lineStart = 0;

  const pushLine = (line: string, offset: number) => {
    const segments: AnswerSegment[] = [];
    // A run of the answer as it is shown, at `start` in the whole answer.
    const add = (shown: string, start: number, bold: boolean) => {
      let at = 0;
      while (at < shown.length) {
        const position = start + at;
        const range = ranges.find((item) => item.start <= position && position < item.end);
        const next = range
          ? Math.min(shown.length, range.end - start)
          : Math.min(
              shown.length,
              ...ranges
                .filter((item) => item.start > position)
                .map((item) => item.start - start),
            );
        const piece: AnswerSegment = { text: shown.slice(at, next), bold };
        if (range) piece.link = { id: range.id, href: range.href };
        segments.push(piece);
        at = next;
      }
    };

    const pattern = /\*\*(.+?)\*\*/g;
    let last = 0;
    for (const match of line.matchAll(pattern)) {
      const start = match.index ?? 0;
      if (start > last) add(line.slice(last, start), offset + last, false);
      add(match[1], offset + start + 2, true);
      last = start + match[0].length;
    }
    if (last < line.length) add(line.slice(last), offset + last, false);
    lines.push(segments);
  };

  for (const match of text.matchAll(linePattern)) {
    const end = match.index ?? 0;
    pushLine(text.slice(lineStart, end), lineStart);
    lineStart = end + match[0].length;
  }
  pushLine(text.slice(lineStart), lineStart);
  return lines;
}

/**
 * A random UUID. `crypto.randomUUID` exists only in secure contexts (https,
 * localhost); a plain-http development host still has `getRandomValues`.
 */
export function createAssistantId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** An answer without its `**` marks, for screen readers. */
export function assistantAnswerPlainText(text: string): string {
  return parseAssistantAnswer(text)
    .map((segments) => segments.map((segment) => segment.text).join(''))
    .join('\n');
}

// ---------------------------------------------------------------------------
// Voice input

/**
 * The recording formats to try, in order: Chrome, Edge and Firefox record
 * webm, Safari mp4. The file name tells the assistant the same as the type.
 */
const RECORDING_FORMATS = [
  { mimeType: 'audio/webm;codecs=opus', fileName: 'voice.webm' },
  { mimeType: 'audio/mp4', fileName: 'voice.mp4' },
  { mimeType: 'audio/ogg;codecs=opus', fileName: 'voice.ogg' },
] as const;

export type RecordingFormat = { mimeType: string; fileName: string };

/** The first format this browser records, or null to let it choose. */
export function pickRecordingFormat(
  isTypeSupported: (type: string) => boolean,
): RecordingFormat | null {
  for (const format of RECORDING_FORMATS) {
    try {
      if (isTypeSupported(format.mimeType)) return { ...format };
    } catch {
      // A browser that throws here doesn't record this type.
    }
  }
  return null;
}

/** A file name matching a recording's type (`audio/webm;codecs=opus` → `voice.webm`). */
export function recordingFileName(type: string): string {
  const base = type.split(';')[0].trim().toLowerCase();
  switch (base) {
    case 'audio/mp4':
    case 'audio/x-m4a':
      return 'voice.mp4';
    case 'audio/ogg':
      return 'voice.ogg';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'voice.wav';
    case 'audio/mpeg':
      return 'voice.mp3';
    case 'audio/aac':
      return 'voice.aac';
    case 'audio/flac':
      return 'voice.flac';
    default:
      return 'voice.webm';
  }
}

/** The input box after a transcript: after any text already there, with a space. */
export function appendTranscript(draft: string, transcript: string): string {
  const text = transcript.trim();
  if (!text) return draft;
  if (!draft.trim()) return text;
  return /\s$/.test(draft) ? `${draft}${text}` : `${draft} ${text}`;
}

/** The recording's running time, `0:00` to `1:00`. */
export function formatVoiceTimer(elapsedMs: number): string {
  const seconds = Math.min(
    Math.floor(ASSISTANT_VOICE_MAX_MS / 1000),
    Math.max(0, Math.floor(elapsedMs / 1000)),
  );
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
