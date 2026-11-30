import {
  ASSISTANT_AUDIO_MAX_BYTES,
  ASSISTANT_VOICE_MAX_MS,
  recordingFileName,
  type AssistantLanguage,
  type RecordingFormat,
} from './assistantChat';

/**
 * Voice input for the CRM assistant chat (the assistant's
 * `docs/frontend/modifications.md`, modification 1), without React: the
 * microphone, the recording, its 60-second stop, and its transcription. The
 * hook `src/hooks/useAssistantVoice.ts` gives it the browser's APIs and the
 * chat's callbacks; tests give it fakes.
 *
 * The text only ever goes to `onText`, which fills the input box. Nothing here
 * sends a chat message. The recording lives in memory until it has been sent
 * for transcription, and the microphone is released as soon as recording
 * stops or is cancelled.
 */

export type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing';

/** The notices shown near the input; they are not chat messages. */
export type VoiceNotice = 'noSpeech' | 'micDenied' | 'voiceUnavailable' | 'voiceTooLong';

export type VoiceState = {
  phase: VoicePhase;
  /** When recording started (`now()`), for the timer. */
  startedAt: number | null;
  notice: VoiceNotice | null;
};

type TrackLike = { stop: () => void };
export type StreamLike = { getTracks: () => TrackLike[] };

/** The part of the browser's MediaRecorder this uses. */
export type RecorderLike = Pick<
  MediaRecorder,
  'mimeType' | 'state' | 'ondataavailable' | 'onstop' | 'onerror' | 'start' | 'stop'
>;

export type VoiceRecording = {
  audio: Blob;
  fileName: string;
  sessionId: string;
  language: AssistantLanguage;
};

/** What a failed transcription carries in its `kind` (AssistantTranscribeError). */
type TranscribeFailureKind = 'signed_out' | 'too_large' | 'unavailable';

export type VoiceDeps<Stream extends StreamLike> = {
  getUserMedia: (constraints: { audio: true }) => Promise<Stream>;
  /** The recording format, or null to let the browser choose. */
  pickFormat: () => RecordingFormat | null;
  createRecorder: (stream: Stream, mimeType: string | null) => RecorderLike;
  /** The text of a recording; rejects with `{ kind }` (or the abort error). */
  transcribe: (recording: VoiceRecording, signal: AbortSignal) => Promise<string>;
  now?: () => number;
};

/** The chat's side, which can change while the controller lives (setHandlers). */
export type VoiceHandlers = {
  /** The chat's id, made now when the chat has none yet. */
  getSessionId: () => string;
  /** The CRM's language when the recording is sent. */
  getLanguage: () => AssistantLanguage;
  /** The transcript, for the input box. Never sends it. */
  onText: (text: string) => void;
};

export type VoiceController = {
  getState: () => VoiceState;
  subscribe: (listener: () => void) => () => void;
  /** Asks for the microphone and records. Ignored unless idle. */
  start: () => Promise<void>;
  /** Stops recording and sends it for transcription. */
  stop: () => void;
  /** Throws the recording away (also while the permission is being asked). */
  cancel: () => void;
  /** Cancels the recording and any transcription in flight. */
  abort: () => void;
  clearNotice: () => void;
  /** The chat's latest callbacks. */
  setHandlers: (handlers: VoiceHandlers) => void;
};

const IDLE: VoiceState = { phase: 'idle', startedAt: null, notice: null };

const DENIED_ERRORS = new Set(['NotAllowedError', 'SecurityError', 'PermissionDeniedError']);

function stopTracks(stream: StreamLike | null) {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Already stopped.
    }
  });
}

export function createVoiceController<Stream extends StreamLike>(
  deps: VoiceDeps<Stream>,
  initialHandlers: VoiceHandlers,
): VoiceController {
  const now = deps.now ?? (() => Date.now());
  let handlers = initialHandlers;
  let state: VoiceState = IDLE;
  const listeners = new Set<() => void>();

  let stream: Stream | null = null;
  let recorder: RecorderLike | null = null;
  let chunks: Blob[] = [];
  let autoStop: ReturnType<typeof setTimeout> | null = null;
  let transcription: AbortController | null = null;
  // Every start, cancel and abort moves this on; a late answer from an older
  // attempt (a permission, a recorder event, a transcript) is dropped.
  let attempt = 0;

  const set = (next: Partial<VoiceState>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };

  const clearAutoStop = () => {
    if (autoStop !== null) clearTimeout(autoStop);
    autoStop = null;
  };

  const release = () => {
    stopTracks(stream);
    stream = null;
  };

  /** Stops the recorder and the microphone without keeping what was recorded. */
  const discardRecording = () => {
    clearAutoStop();
    const current = recorder;
    recorder = null;
    chunks = [];
    try {
      if (current && current.state !== 'inactive') current.stop();
    } catch {
      // Already stopped.
    }
    release();
  };

  const finish = async (id: number, finished: RecorderLike) => {
    if (id !== attempt) return;
    clearAutoStop();
    release();
    recorder = null;

    // The recorder's own type; a browser that reports none still types its data.
    const type = finished.mimeType || chunks[0]?.type || '';
    const audio = new Blob(chunks, type ? { type } : undefined);
    chunks = [];
    if (audio.size === 0) {
      set({ phase: 'idle', startedAt: null, notice: 'noSpeech' });
      return;
    }
    if (audio.size > ASSISTANT_AUDIO_MAX_BYTES) {
      set({ phase: 'idle', startedAt: null, notice: 'voiceTooLong' });
      return;
    }

    set({ phase: 'transcribing', startedAt: null });
    const controller = new AbortController();
    transcription = controller;
    try {
      const text = await deps.transcribe(
        {
          audio,
          fileName: recordingFileName(audio.type),
          // Read when the recording is sent: a new chat gets its id now.
          sessionId: handlers.getSessionId(),
          language: handlers.getLanguage(),
        },
        controller.signal,
      );
      if (controller.signal.aborted || id !== attempt) return;
      const heard = text.trim();
      set({ phase: 'idle', notice: heard ? null : 'noSpeech' });
      if (heard) handlers.onText(heard);
    } catch (error) {
      if (controller.signal.aborted || id !== attempt) return;
      const kind = (error as { kind?: TranscribeFailureKind } | null)?.kind;
      // Signed out: the app shows its own screen (SessionGate).
      set({
        phase: 'idle',
        notice:
          kind === 'signed_out' ? null : kind === 'too_large' ? 'voiceTooLong' : 'voiceUnavailable',
      });
    } finally {
      if (transcription === controller) transcription = null;
    }
  };

  const stop = () => {
    if (state.phase !== 'recording' || !recorder) return;
    clearAutoStop();
    const current = recorder;
    set({ phase: 'transcribing', startedAt: null });
    try {
      // The recorder hands over what it has, then `onstop` sends it.
      current.stop();
    } catch {
      attempt += 1;
      recorder = null;
      chunks = [];
      release();
      set({ phase: 'idle', notice: 'voiceUnavailable' });
      return;
    }
    // The microphone goes off now; the recorder already has the audio.
    release();
  };

  const start = async () => {
    if (state.phase !== 'idle') return;
    attempt += 1;
    const id = attempt;
    set({ phase: 'requesting', startedAt: null, notice: null });

    let media: Stream;
    try {
      media = await deps.getUserMedia({ audio: true });
    } catch (error) {
      if (id !== attempt) return;
      const name = (error as { name?: string } | null)?.name ?? '';
      set({ phase: 'idle', notice: DENIED_ERRORS.has(name) ? 'micDenied' : 'voiceUnavailable' });
      return;
    }
    // Cancelled (Escape, the panel closed) while the permission was asked.
    if (id !== attempt) {
      stopTracks(media);
      return;
    }
    stream = media;

    let created: RecorderLike;
    try {
      created = deps.createRecorder(media, deps.pickFormat()?.mimeType ?? null);
    } catch {
      release();
      set({ phase: 'idle', notice: 'voiceUnavailable' });
      return;
    }
    recorder = created;
    chunks = [];
    created.ondataavailable = (event) => {
      if (id === attempt && event.data && event.data.size > 0) chunks.push(event.data);
    };
    created.onstop = () => void finish(id, created);
    created.onerror = () => {
      if (id !== attempt) return;
      attempt += 1;
      discardRecording();
      set({ phase: 'idle', startedAt: null, notice: 'voiceUnavailable' });
    };

    try {
      created.start();
    } catch {
      recorder = null;
      release();
      set({ phase: 'idle', notice: 'voiceUnavailable' });
      return;
    }
    set({ phase: 'recording', startedAt: now() });
    autoStop = setTimeout(stop, ASSISTANT_VOICE_MAX_MS);
  };

  const cancel = () => {
    if (state.phase !== 'requesting' && state.phase !== 'recording') return;
    attempt += 1;
    discardRecording();
    set({ phase: 'idle', startedAt: null });
  };

  const abort = () => {
    attempt += 1;
    transcription?.abort();
    transcription = null;
    discardRecording();
    if (state.phase !== 'idle' || state.notice) set({ ...IDLE });
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    stop,
    cancel,
    abort,
    clearNotice: () => {
      if (state.notice) set({ notice: null });
    },
    setHandlers: (next) => {
      handlers = next;
    },
  };
}

/**
 * Whether this browser can record here: the microphone API and MediaRecorder
 * exist, on HTTPS or localhost. Only after mount; the server can't tell.
 */
export function canRecordVoice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.isSecureContext === true &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof window.MediaRecorder === 'function'
  );
}
