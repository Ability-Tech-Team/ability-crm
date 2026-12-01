'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import {
  ASSISTANT_VOICE_BITS_PER_SECOND,
  assistantLanguageOf,
  pickRecordingFormat,
} from '@/src/lib/assistantChat';
import {
  canRecordVoice,
  createVoiceController,
  type VoiceController,
  type VoiceHandlers,
} from '@/src/lib/assistantVoice';
import { runAfterCommit } from '@/src/lib/runAfterCommit';
import { transcribeAssistantAudio } from '@/src/services/assistant';

const TIMER_TICK_MS = 250;

type VoiceCallbacks = {
  /** The transcript, for the input box. Never sends it. */
  onText: (text: string) => void;
  /** The chat's id, made and stored now when the chat has none yet. */
  getSessionId: () => string;
};

function browserController(handlers: VoiceHandlers): VoiceController {
  return createVoiceController(
    {
      getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      pickFormat: () =>
        pickRecordingFormat((type) => MediaRecorder.isTypeSupported(type)),
      createRecorder: (stream, mimeType) =>
        new MediaRecorder(stream, {
          ...(mimeType && { mimeType }),
          audioBitsPerSecond: ASSISTANT_VOICE_BITS_PER_SECOND,
        }),
      transcribe: (recording, signal) =>
        transcribeAssistantAudio(
          {
            audio: recording.audio,
            fileName: recording.fileName,
            session_id: recording.sessionId,
            ui_lang: recording.language,
          },
          signal,
        ),
    },
    handlers,
  );
}

/**
 * Voice input for the assistant chat (src/lib/assistantVoice.ts): whether the
 * browser can record, the recording's state and timer, and its notices. The
 * microphone is released when recording stops or is cancelled, and when the
 * component using this unmounts.
 */
export function useAssistantVoice(callbacks: VoiceCallbacks) {
  const locale = useLocale();
  const { onText, getSessionId } = callbacks;
  const [controller] = useState(() =>
    browserController({
      onText,
      getSessionId,
      getLanguage: () => assistantLanguageOf(locale),
    }),
  );
  // The chat's latest callbacks and language, for the next recording.
  useEffect(() => {
    controller.setHandlers({
      onText,
      getSessionId,
      getLanguage: () => assistantLanguageOf(locale),
    });
  }, [controller, onText, getSessionId, locale]);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );

  // Known only in the browser, after mount.
  const [supported, setSupported] = useState(false);
  useEffect(() => runAfterCommit(() => setSupported(canRecordVoice())), []);

  // The running timer while recording.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (state.phase !== 'recording') return;
    const cancelFirst = runAfterCommit(() => setNow(Date.now()));
    const timer = setInterval(() => setNow(Date.now()), TIMER_TICK_MS);
    return () => {
      cancelFirst();
      clearInterval(timer);
    };
  }, [state.phase]);

  // Leaving (the panel unmounts): the microphone goes off, nothing is sent.
  useEffect(() => () => controller.abort(), [controller]);

  const elapsedMs =
    state.phase === 'recording' && state.startedAt !== null
      ? Math.max(0, now - state.startedAt)
      : 0;

  return {
    supported,
    phase: state.phase,
    recording: state.phase === 'requesting' || state.phase === 'recording',
    transcribing: state.phase === 'transcribing',
    notice: state.notice,
    elapsedMs,
    start: controller.start,
    stop: controller.stop,
    cancel: controller.cancel,
    abort: controller.abort,
    clearNotice: controller.clearNotice,
  };
}
