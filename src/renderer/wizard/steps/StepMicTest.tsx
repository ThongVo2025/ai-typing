import React, { useEffect, useRef, useState } from 'react';
import { AudioCapture } from '../../lib/audio-capture';
import { MicPicker } from '../../settings/components/MicPicker';

interface StepMicTestProps {
  micDeviceId: string;
  onMicDeviceIdChange: (deviceId: string) => void;
  /** Reports true the first time any sound is detected this wizard session (monotonic — used by StepDone's checklist). */
  onHeardChange: (heard: boolean) => void;
}

/** Same fast-attack/slow-decay formula as the overlay's VU meter (src/renderer/overlay/App.tsx). */
const VU_GAIN = 4;
const HEARD_THRESHOLD = 0.02;
const HEARD_WINDOW_MS = 3000;
const NOT_HEARD_HINT =
  'Không nghe thấy gì — nói thử, hoặc kiểm tra Windows Settings ▸ Privacy & security ▸ Microphone';
/** Mirrors MicPicker's own PERMISSION_HINT wording for a getUserMedia failure. */
const CAPTURE_ERROR_HINT =
  'Không truy cập được micro — kiểm tra quyền trong Windows Settings ▸ Privacy & security ▸ Microphone';

/**
 * Step 3: live mic level test. Always allowed to continue (there's a "Bỏ qua"
 * link in the footer too) — this is feedback, not a gate. Capture restarts
 * whenever the selected device changes, and always stops on unmount.
 */
export function StepMicTest({
  micDeviceId,
  onMicDeviceIdChange,
  onHeardChange,
}: StepMicTestProps): React.JSX.Element {
  const [level, setLevel] = useState(0);
  const [heardRecently, setHeardRecently] = useState(false);
  const [pastGrace, setPastGrace] = useState(false);
  const [error, setError] = useState('');
  const lastHeardAt = useRef(0);

  useEffect(() => {
    const capture = new AudioCapture();
    let cancelled = false;
    setLevel(0);
    setHeardRecently(false);
    setPastGrace(false);
    setError('');
    lastHeardAt.current = 0;

    capture
      .start(
        () => {}, // no STT here — this step only cares about the level
        (rms) => {
          if (cancelled) return;
          setLevel((prev) => Math.min(1, Math.max(rms * VU_GAIN, prev * 0.75)));
          if (rms > HEARD_THRESHOLD) {
            lastHeardAt.current = Date.now();
            setHeardRecently(true);
            onHeardChange(true);
          }
        },
        micDeviceId || undefined,
      )
      .then(() => {
        // Unmounted/device-switched while getUserMedia was still pending (permission
        // grants are synchronous in this app — see setPermissionRequestHandler in
        // index.ts — but device open latency isn't) — the cleanup below already ran
        // and found nothing to stop yet, so stop it now instead of leaving the mic open.
        if (cancelled) void capture.stop();
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('StepMicTest: capture failed to start:', err);
        setError(CAPTURE_ERROR_HINT);
      });

    const graceTimer = setTimeout(() => setPastGrace(true), HEARD_WINDOW_MS);
    // "heard" reflects the last HEARD_WINDOW_MS, not "ever since mount" — re-checked on a
    // timer since there's no new rms callback to react to while the user stays silent.
    const rollingCheck = setInterval(() => {
      if (lastHeardAt.current && Date.now() - lastHeardAt.current > HEARD_WINDOW_MS) {
        setHeardRecently(false);
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(graceTimer);
      clearInterval(rollingCheck);
      void capture.stop();
    };
  }, [micDeviceId, onHeardChange]);

  return (
    <div className="wizard-step">
      <h1>Kiểm tra micro</h1>
      <p className="wizard-pitch">Nói thử một câu — thanh dưới đây sẽ nhảy theo giọng của bạn.</p>
      <MicPicker value={micDeviceId} onChange={onMicDeviceIdChange} autoInit />
      <div className="vu-bar-track">
        <div className="vu-bar-fill" style={{ width: `${Math.max(2, level * 100)}%` }} />
      </div>
      {error ? (
        <div className="hint error-text">{error}</div>
      ) : heardRecently ? (
        <div className="hint mic-status-ok">✓ Nghe thấy bạn rồi!</div>
      ) : pastGrace ? (
        <div className="hint mic-status-warn">{NOT_HEARD_HINT}</div>
      ) : (
        <div className="hint">Nói thử một câu để kiểm tra micro…</div>
      )}
    </div>
  );
}
