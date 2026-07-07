import React, { useEffect, useRef, useState } from 'react';
import type { ResultToast, SessionStatePayload, SttInterim } from '../../shared/types';
import { AudioCapture } from '../lib/audio-capture';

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

/** States rendered with a border-spinner instead of a plain dot (see overlay.css). */
const SPINNER_STATES = new Set(['connecting', 'finalizing', 'correcting']);

/** Per-bar height multipliers for a natural VU-meter look (7 bars). */
const VU_BAR_WEIGHTS = [0.5, 0.7, 0.9, 1, 0.9, 0.7, 0.5];
const VU_MAX_HEIGHT = 16;
/** Fast-attack/slow-decay gain applied to the raw worklet RMS before display. */
const VU_GAIN = 4;

const TOAST_DEFAULT_MS = 12000;
const TOAST_LEAVE_MS = 180;
const TOAST_MIN_RESUME_MS = 1500;

/** Map a getUserMedia failure to a friendly Vietnamese message. */
function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === 'NotAllowedError') {
    return 'Windows đang chặn micro — bật trong Settings ▸ Privacy & security ▸ Microphone';
  }
  if (name === 'NotFoundError') {
    return 'Không tìm thấy micro nào';
  }
  const message = err instanceof Error ? err.message : String(err);
  return `Không mở được micro: ${message}`;
}

export function App(): React.JSX.Element {
  const [session, setSession] = useState<SessionStatePayload>({ state: 'idle' });
  const [finalText, setFinalText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [level, setLevel] = useState(0);
  const [toast, setToast] = useState<ResultToast | null>(null);
  const [toastLeaving, setToastLeaving] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastLeaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastExpiryAt = useRef(0);
  const toastRemainingMs = useRef(0);
  const capture = useRef<AudioCapture | null>(null);
  const ttsAudio = useRef<HTMLAudioElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  function clearToastTimers(): void {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
    if (toastLeaveTimer.current) {
      clearTimeout(toastLeaveTimer.current);
      toastLeaveTimer.current = null;
    }
  }

  /** Fade out, then unmount — mirrors the ~160ms enter animation on the way out. */
  function hideToast(): void {
    setToastLeaving(true);
    toastLeaveTimer.current = setTimeout(() => {
      setToast(null);
      setToastLeaving(false);
    }, TOAST_LEAVE_MS);
  }

  useEffect(() => {
    const offMicStart = window.overlayApi.onMicStart(() => {
      console.log('MicStart received — starting capture');
      if (!capture.current) capture.current = new AudioCapture();
      capture.current
        .start(
          (chunk) => window.overlayApi.sendAudioChunk(chunk),
          (rms) => setLevel((prev) => Math.min(1, Math.max(rms * VU_GAIN, prev * 0.75))),
        )
        .then(() => console.log('mic capture running'))
        .catch((err) => {
          console.error('audio-capture start failed:', err);
          window.overlayApi.micError(micErrorMessage(err));
        });
    });
    const offMicStop = window.overlayApi.onMicStop(() => {
      void capture.current?.stop();
      setLevel(0);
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
      audio.onended = () => {
        URL.revokeObjectURL(url);
        window.overlayApi.ttsEnded();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        window.overlayApi.ttsEnded();
      };
      void audio.play().catch((err) => {
        console.error('[tts] playback failed:', err);
        window.overlayApi.ttsEnded();
      });
    });
    const offTtsStop = window.overlayApi.onTtsStop(() => {
      if (ttsAudio.current) {
        ttsAudio.current.pause();
        URL.revokeObjectURL(ttsAudio.current.src);
        ttsAudio.current = null;
      }
      // Tell main the playback lifecycle is over even if nothing was actually
      // playing — resolving main's speaking-block wait is a safe no-op then.
      window.overlayApi.ttsEnded();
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
      clearToastTimers();
      setToastLeaving(false);
      setToast(t);
      const durationMs = t.durationMs ?? TOAST_DEFAULT_MS;
      toastExpiryAt.current = Date.now() + durationMs;
      toastTimer.current = setTimeout(hideToast, durationMs);
    });
    window.overlayApi.ready();
    return () => {
      offState();
      offInterim();
      offToast();
      clearToastTimers();
    };
  }, []);

  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [finalText, interimText]);

  const showTranscript =
    session.state !== 'idle' && (finalText || interimText || session.state === 'recording');
  const showSettingsButton = session.state === 'error' && !!session.message?.includes('Cài đặt');

  return (
    <div className="theme-dark overlay">
      {toast && (
        <div
          className={['toast', toast.insertFailed ? 'warn' : '', toastLeaving ? 'toast-leaving' : '']
            .filter(Boolean)
            .join(' ')}
          onMouseEnter={() => {
            // Reading — pause both the local toast timer and main's overlay hide timer.
            if (toastTimer.current) {
              clearTimeout(toastTimer.current);
              toastTimer.current = null;
            }
            toastRemainingMs.current = toastExpiryAt.current - Date.now();
            window.overlayApi.toastHover(true);
          }}
          onMouseLeave={() => {
            const remaining = Math.max(toastRemainingMs.current, TOAST_MIN_RESUME_MS);
            toastExpiryAt.current = Date.now() + remaining;
            toastTimer.current = setTimeout(hideToast, remaining);
            window.overlayApi.toastHover(false);
          }}
        >
          <button
            className="toast-close"
            aria-label="Đóng"
            onClick={() => {
              clearToastTimers();
              hideToast();
              window.overlayApi.toastDismiss();
            }}
          >
            ✕
          </button>
          <div className="toast-sentence">{toast.correctedEnglish}</div>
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
          {toast.errors.length > 3 && (
            <div className="toast-more">+{toast.errors.length - 3} lỗi nữa</div>
          )}
        </div>
      )}
      <div className="card" data-state={session.state}>
        <div className="status-row">
          {SPINNER_STATES.has(session.state) ? <div className="spinner" /> : <div className="dot" />}
          <div className="status-label">
            {session.state === 'error' ? '⚠ ' : ''}
            {session.message ?? STATE_LABELS[session.state] ?? session.state}
            {session.state === 'speaking' ? ' · Esc để dừng' : ''}
          </div>
          {session.state === 'recording' && (
            <div className="vu-meter">
              {VU_BAR_WEIGHTS.map((w, i) => (
                <div
                  key={i}
                  className="vu-bar"
                  style={{ height: `${Math.max(2, level * w * VU_MAX_HEIGHT)}px` }}
                />
              ))}
            </div>
          )}
        </div>
        {showSettingsButton && (
          <button className="settings-btn" onClick={() => window.overlayApi.openSettings()}>
            Mở Cài đặt
          </button>
        )}
        {showTranscript && (
          <div className="transcript" ref={transcriptRef}>
            {finalText}
            {finalText && interimText ? ' ' : ''}
            {interimText && <span className="interim">{interimText}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
