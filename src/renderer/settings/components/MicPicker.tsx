import React, { useEffect, useRef, useState } from 'react';

interface MicPickerProps {
  /** '' means "system default" — matches settings.micDeviceId ?? ''. */
  value: string;
  onChange: (deviceId: string) => void;
  /**
   * When true, enumerate devices immediately on mount (the wizard's mic-test
   * step legitimately wants that). Default false: getUserMedia briefly
   * ACTIVATES the mic hardware and the app auto-grants media permission, so
   * Settings must not touch the mic just because the window opened — devices
   * are listed lazily on first interaction with the select instead.
   */
  autoInit?: boolean;
}

const PERMISSION_HINT =
  'Không truy cập được micro — kiểm tra quyền trong Windows Settings ▸ Privacy & security ▸ Microphone';

/**
 * getUserMedia unlocks device labels (otherwise enumerateDevices() returns
 * anonymous ids with empty labels) — grab the stream, stop it immediately,
 * then enumerate. The overlay's own capture (Task 7) opens the mic for real
 * when dictation starts; this call is only to read the device list.
 */
export function MicPicker({
  value,
  onChange,
  autoInit = false,
}: MicPickerProps): React.JSX.Element {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(false);
  const unmounted = useRef(false);

  const init = () => {
    if (started.current) return;
    started.current = true;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((t) => t.stop());
        return navigator.mediaDevices.enumerateDevices();
      })
      .then((all) => {
        if (unmounted.current) return;
        setDevices(all.filter((d) => d.kind === 'audioinput'));
        setInitialized(true);
      })
      .catch((err) => {
        if (unmounted.current) return;
        console.error('MicPicker: getUserMedia failed:', err);
        setError(PERMISSION_HINT);
        setInitialized(true);
      });
  };

  useEffect(() => {
    unmounted.current = false;
    if (autoInit) init();
    return () => {
      unmounted.current = true;
    };
  }, [autoInit]);

  return (
    <div className="field">
      <label>Micro</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} onFocus={init}>
        <option value="">Mặc định của hệ thống</option>
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || 'Micro không tên'}
          </option>
        ))}
      </select>
      {!initialized && !error && <div className="hint">Bấm để liệt kê thiết bị</div>}
      {error && <div className="hint error-text">{error}</div>}
    </div>
  );
}
