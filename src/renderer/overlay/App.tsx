import React, { useEffect, useRef, useState } from 'react';
import type { ResultToast, SessionStatePayload, SttInterim } from '../../shared/types';
import { AudioCapture } from './audio-capture';

const STATE_LABELS: Record<string, string> = {
  idle: 'Sẵn sàng',
  connecting: 'Đang kết nối…',
  recording: 'Đang nghe — nói tiếng Anh',
  finalizing: 'Đang chốt câu…',
  correcting: 'Đang sửa câu…',
  inserting: 'Đang chèn…',
  speaking: 'Đang đọc lại',
  error: 'Lỗi',
};

function dotClass(state: string): string {
  if (state === 'recording') return 'dot recording';
  if (state === 'error') return 'dot error';
  if (state === 'speaking') return 'dot speaking';
  if (state === 'idle') return 'dot';
  return 'dot busy';
}

export function App(): React.JSX.Element {
  const [session, setSession] = useState<SessionStatePayload>({ state: 'idle' });
  const [finalText, setFinalText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [toast, setToast] = useState<ResultToast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capture = useRef<AudioCapture | null>(null);
  const ttsAudio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const offMicStart = window.overlayApi.onMicStart(() => {
      console.log('MicStart received — starting capture');
      if (!capture.current) capture.current = new AudioCapture();
      capture.current
        .start((chunk) => window.overlayApi.sendAudioChunk(chunk))
        .then(() => console.log('mic capture running'))
        .catch((err) => console.error('audio-capture start failed:', err));
    });
    const offMicStop = window.overlayApi.onMicStop(() => {
      void capture.current?.stop();
    });
    const offTts = window.overlayApi.onTtsPlay((wav) => {
      // Stop any previous playback, then play the fresh WAV.
      if (ttsAudio.current) {
        ttsAudio.current.pause();
        URL.revokeObjectURL(ttsAudio.current.src);
      }
      const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      const audio = new Audio(url);
      ttsAudio.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      void audio.play().catch((err) => console.error('[tts] playback failed:', err));
    });
    const offTtsStop = window.overlayApi.onTtsStop(() => {
      if (ttsAudio.current) {
        ttsAudio.current.pause();
        URL.revokeObjectURL(ttsAudio.current.src);
        ttsAudio.current = null;
      }
    });
    return () => {
      offMicStart();
      offMicStop();
      offTts();
      offTtsStop();
    };
  }, []);

  useEffect(() => {
    const offState = window.overlayApi.onSessionState((s: SessionStatePayload) => {
      console.log(`session state received: ${s.state}${s.message ? ` (${s.message})` : ''}`);
      setSession(s);
      if (s.state === 'recording' || s.state === 'connecting') {
        setFinalText('');
        setInterimText('');
        setToast(null);
      }
    });
    const offInterim = window.overlayApi.onInterim((i: SttInterim) => {
      if (i.isFinal) {
        setFinalText((prev) => (prev ? `${prev} ${i.transcript}` : i.transcript));
        setInterimText('');
      } else {
        setInterimText(i.transcript);
      }
    });
    const offToast = window.overlayApi.onToast((t: ResultToast) => {
      setToast(t);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), t.durationMs ?? 12000);
    });
    window.overlayApi.ready();
    return () => {
      offState();
      offInterim();
      offToast();
    };
  }, []);

  const showTranscript =
    session.state !== 'idle' && (finalText || interimText || session.state === 'recording');

  return (
    <div className="theme-dark overlay">
      {toast && (
        <div
          className={toast.insertFailed ? 'toast warn' : 'toast'}
          onMouseEnter={() => {
            // Reading — pause both the local toast timer and main's overlay hide timer.
            if (toastTimer.current) clearTimeout(toastTimer.current);
            window.overlayApi.toastHover(true);
          }}
          onMouseLeave={() => {
            toastTimer.current = setTimeout(() => setToast(null), 4000);
            window.overlayApi.toastHover(false);
          }}
        >
          <button
            className="toast-close"
            aria-label="Đóng"
            onClick={() => {
              if (toastTimer.current) clearTimeout(toastTimer.current);
              setToast(null);
              window.overlayApi.toastDismiss();
            }}
          >
            ✕
          </button>
          <div className="toast-title">
            {toast.insertFailed
              ? 'Không chèn được — đã copy vào clipboard'
              : toast.errors.length === 0
                ? 'Câu của bạn đã chuẩn ✓'
                : `Đã sửa ${toast.errors.length} lỗi`}
          </div>
          {toast.errors.slice(0, 3).map((e, i) => (
            <div className="toast-error" key={i}>
              <span className="from">{e.original}</span> → <span className="to">{e.corrected}</span>
              <div className="why">{e.explanation_vi}</div>
            </div>
          ))}
        </div>
      )}
      <div className="card">
        <div className="status-row">
          <div className={dotClass(session.state)} />
          <div className="status-label">
            {session.message ?? STATE_LABELS[session.state] ?? session.state}
          </div>
        </div>
        {showTranscript && (
          <div className="transcript">
            {finalText}
            {finalText && interimText ? ' ' : ''}
            {interimText && <span className="interim">{interimText}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
