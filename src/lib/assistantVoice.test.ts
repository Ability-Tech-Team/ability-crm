import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_AUDIO_MAX_BYTES, type AssistantLanguage } from './assistantChat';
import {
  createVoiceController,
  type RecorderLike,
  type StreamLike,
  type VoiceRecording,
} from './assistantVoice';

/** A MediaRecorder that hands over `chunk` when stopped, a moment later, as browsers do. */
class FakeRecorder implements RecorderLike {
  state: RecordingState = 'inactive';
  ondataavailable: RecorderLike['ondataavailable'] = null;
  onstop: RecorderLike['onstop'] = null;
  onerror: RecorderLike['onerror'] = null;
  constructor(
    readonly mimeType: string,
    private readonly chunk: Blob | null,
  ) {}
  start() {
    this.state = 'recording';
  }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    queueMicrotask(() => {
      const self = this as unknown as MediaRecorder;
      if (this.chunk) this.ondataavailable?.call(self, { data: this.chunk } as unknown as BlobEvent);
      this.onstop?.call(self, new Event('stop'));
    });
  }
}

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const SESSION = '6f1c2c1e-8f0b-4f7e-9a53-2f6a3f0f5d11';
const webm = (size = 1000) => new Blob([new Uint8Array(size)], { type: 'audio/webm;codecs=opus' });

function setup({
  getUserMedia,
  chunk = webm(),
  format = { mimeType: 'audio/webm;codecs=opus', fileName: 'voice.webm' },
  transcribe = async () => 'How do I add a ticket?',
  language = 'en',
}: {
  getUserMedia?: () => Promise<StreamLike>;
  chunk?: Blob | null;
  format?: { mimeType: string; fileName: string } | null;
  transcribe?: (recording: VoiceRecording, signal: AbortSignal) => Promise<string>;
  language?: AssistantLanguage;
} = {}) {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const stream: StreamLike = { getTracks: () => tracks };
  const recorders: FakeRecorder[] = [];
  const lang = { current: language };
  const onText = vi.fn();
  const getSessionId = vi.fn(() => SESSION);
  const transcribeMock = vi.fn(transcribe);
  const getUserMediaMock = vi.fn(getUserMedia ?? (async () => stream));
  const controller = createVoiceController({
    getUserMedia: getUserMediaMock,
    pickFormat: () => format,
    createRecorder: (_stream, mimeType) => {
      const recorder = new FakeRecorder(mimeType ?? '', chunk);
      recorders.push(recorder);
      return recorder;
    },
    transcribe: transcribeMock,
  }, {
    getSessionId,
    getLanguage: () => lang.current,
    onText,
  });
  const micOff = () => tracks.every((track) => track.stop.mock.calls.length > 0);
  return { controller, tracks, stream, recorders, onText, getSessionId, transcribe: transcribeMock, getUserMedia: getUserMediaMock, lang, micOff };
}

/** Lets the promises and recorder events that are due run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  vi.useRealTimers();
});

describe('recording a question', () => {
  it('records, stops, and puts the text in the box without sending anything', async () => {
    const voice = setup();
    await voice.controller.start();
    expect(voice.controller.getState().phase).toBe('recording');
    expect(voice.recorders[0].mimeType).toBe('audio/webm;codecs=opus');

    voice.controller.stop();
    expect(voice.controller.getState().phase).toBe('transcribing');
    // The microphone goes off as soon as recording stops.
    expect(voice.micOff()).toBe(true);
    await settle();

    expect(voice.transcribe).toHaveBeenCalledTimes(1);
    const [recording] = voice.transcribe.mock.calls[0];
    expect(recording.audio.size).toBe(1000);
    expect(recording.audio.type).toBe('audio/webm;codecs=opus');
    expect(recording.fileName).toBe('voice.webm');
    expect(recording.sessionId).toBe(SESSION);
    expect(recording.language).toBe('en');
    expect(voice.onText).toHaveBeenCalledExactlyOnceWith('How do I add a ticket?');
    expect(voice.controller.getState()).toEqual({ phase: 'idle', startedAt: null, notice: null });
  });

  it('records Safari\'s mp4 and names it voice.mp4', async () => {
    const voice = setup({
      format: { mimeType: 'audio/mp4', fileName: 'voice.mp4' },
      chunk: new Blob([new Uint8Array(10)], { type: 'audio/mp4' }),
    });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    const [recording] = voice.transcribe.mock.calls[0];
    expect(recording.audio.type).toBe('audio/mp4');
    expect(recording.fileName).toBe('voice.mp4');
  });

  it('lets the browser choose when it records none of the listed formats', async () => {
    const voice = setup({ format: null, chunk: new Blob([new Uint8Array(10)], { type: 'audio/ogg' }) });
    await voice.controller.start();
    expect(voice.recorders[0].mimeType).toBe('');
    voice.controller.stop();
    await settle();
    const [recording] = voice.transcribe.mock.calls[0];
    expect(recording.audio.type).toBe('audio/ogg');
    expect(recording.fileName).toBe('voice.ogg');
  });

  it('reads the chat id and the language when the recording is sent, not when it starts', async () => {
    const voice = setup();
    await voice.controller.start();
    expect(voice.getSessionId).not.toHaveBeenCalled();
    voice.lang.current = 'ar';
    voice.controller.stop();
    await settle();
    expect(voice.getSessionId).toHaveBeenCalledTimes(1);
    expect(voice.transcribe.mock.calls[0][0].language).toBe('ar');
  });

  it('stops by itself after 60 seconds and sends the recording', async () => {
    vi.useFakeTimers();
    const voice = setup();
    await voice.controller.start();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(voice.controller.getState().phase).toBe('recording');
    await vi.advanceTimersByTimeAsync(1);
    expect(voice.micOff()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(voice.transcribe).toHaveBeenCalledTimes(1);
    expect(voice.onText).toHaveBeenCalledTimes(1);
  });

  it('takes one recording and one transcription at a time', async () => {
    const reply = deferred<string>();
    const voice = setup({ transcribe: () => reply.promise });
    await Promise.all([voice.controller.start(), voice.controller.start()]);
    expect(voice.getUserMedia).toHaveBeenCalledTimes(1);

    voice.controller.stop();
    await settle();
    expect(voice.controller.getState().phase).toBe('transcribing');
    await voice.controller.start();
    expect(voice.getUserMedia).toHaveBeenCalledTimes(1);

    reply.resolve('Done');
    await settle();
    expect(voice.controller.getState().phase).toBe('idle');
  });

  it('uses the chat\'s latest callbacks', async () => {
    const voice = setup();
    const onText = vi.fn();
    voice.controller.setHandlers({ getSessionId: () => 'new-chat', getLanguage: () => 'ar', onText });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.transcribe.mock.calls[0][0]).toMatchObject({ sessionId: 'new-chat', language: 'ar' });
    expect(onText).toHaveBeenCalledOnce();
    expect(voice.onText).not.toHaveBeenCalled();
  });

  it('tells its listeners about every change', async () => {
    const voice = setup();
    const phases: string[] = [];
    const unsubscribe = voice.controller.subscribe(() => phases.push(voice.controller.getState().phase));
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    unsubscribe();
    expect(phases).toEqual(['requesting', 'recording', 'transcribing', 'transcribing', 'idle']);
  });
});

describe('throwing a recording away', () => {
  it('cancels without sending, and turns the microphone off', async () => {
    const voice = setup();
    await voice.controller.start();
    voice.controller.cancel();
    expect(voice.micOff()).toBe(true);
    expect(voice.controller.getState().phase).toBe('idle');
    await settle();
    expect(voice.transcribe).not.toHaveBeenCalled();
    expect(voice.onText).not.toHaveBeenCalled();
  });

  it('releases a microphone the browser grants after the recording was cancelled', async () => {
    const permission = deferred<StreamLike>();
    const voice = setup({ getUserMedia: () => permission.promise });
    const starting = voice.controller.start();
    expect(voice.controller.getState().phase).toBe('requesting');
    voice.controller.cancel();
    permission.resolve(voice.stream);
    await starting;
    expect(voice.micOff()).toBe(true);
    expect(voice.recorders).toHaveLength(0);
    expect(voice.controller.getState().phase).toBe('idle');
  });

  it('aborts a transcription on the way (New chat, leaving), and drops its text', async () => {
    const reply = deferred<string>();
    let signal: AbortSignal | undefined;
    const voice = setup({
      transcribe: (_recording, abortSignal) => {
        signal = abortSignal;
        return reply.promise;
      },
    });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    voice.controller.abort();
    expect(signal?.aborted).toBe(true);
    reply.resolve('Too late');
    await settle();
    expect(voice.onText).not.toHaveBeenCalled();
    expect(voice.controller.getState()).toEqual({ phase: 'idle', startedAt: null, notice: null });
  });

  it('stops the microphone when the recorder fails', async () => {
    const voice = setup();
    await voice.controller.start();
    voice.recorders[0].onerror?.call(voice.recorders[0] as unknown as MediaRecorder, new Event('error') as ErrorEvent);
    expect(voice.micOff()).toBe(true);
    expect(voice.controller.getState()).toMatchObject({ phase: 'idle', notice: 'voiceUnavailable' });
    await settle();
    expect(voice.transcribe).not.toHaveBeenCalled();
  });
});

describe('notices', () => {
  it.each([
    ['NotAllowedError', 'micDenied'],
    ['SecurityError', 'micDenied'],
    ['NotFoundError', 'voiceUnavailable'],
    ['NotReadableError', 'voiceUnavailable'],
  ])('shows %s as %s, and keeps typing available', async (name, notice) => {
    const voice = setup({ getUserMedia: () => Promise.reject(Object.assign(new Error('mic'), { name })) });
    await voice.controller.start();
    expect(voice.controller.getState()).toEqual({ phase: 'idle', startedAt: null, notice });
    expect(voice.recorders).toHaveLength(0);
  });

  it('shows noSpeech for an empty transcript and leaves the box alone', async () => {
    const voice = setup({ transcribe: async () => '   ' });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.onText).not.toHaveBeenCalled();
    expect(voice.controller.getState().notice).toBe('noSpeech');
  });

  it('shows noSpeech for a recording with no audio, without sending it', async () => {
    const voice = setup({ chunk: null });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.transcribe).not.toHaveBeenCalled();
    expect(voice.controller.getState().notice).toBe('noSpeech');
  });

  it('shows voiceTooLong for a recording over 5 MB, without sending it', async () => {
    const voice = setup({ chunk: webm(ASSISTANT_AUDIO_MAX_BYTES + 1) });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.transcribe).not.toHaveBeenCalled();
    expect(voice.controller.getState().notice).toBe('voiceTooLong');
  });

  it.each([
    ['too_large', 'voiceTooLong'],
    ['unavailable', 'voiceUnavailable'],
    [undefined, 'voiceUnavailable'],
    ['signed_out', null],
  ])('shows a %s transcription failure as %s', async (kind, notice) => {
    const voice = setup({ transcribe: () => Promise.reject(Object.assign(new Error('x'), { kind })) });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.onText).not.toHaveBeenCalled();
    expect(voice.controller.getState()).toEqual({ phase: 'idle', startedAt: null, notice });
  });

  it('clears a notice on the next action', async () => {
    const voice = setup({ transcribe: async () => '' });
    await voice.controller.start();
    voice.controller.stop();
    await settle();
    expect(voice.controller.getState().notice).toBe('noSpeech');
    voice.controller.clearNotice();
    expect(voice.controller.getState().notice).toBeNull();

    voice.controller.stop();
    await settle();
    await voice.controller.start();
    expect(voice.controller.getState()).toMatchObject({ phase: 'recording', notice: null });
  });
});
