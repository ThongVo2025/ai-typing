import React, { useEffect, useState } from 'react';

interface MicPickerProps {
  /** '' means "system default" — matches settings.micDeviceId ?? ''. */
  value: string;
  onChange: (deviceId: string) => void;
}

const PERMISSION_HINT =
  'Không truy cập được micro — kiểm tra quyền trong Windows Settings ▸ Privacy & security ▸ Microphone';

/**
 * getUserMedia unlocks device labels (otherwise enumerateDevices() returns
 * anonymous ids with empty labels) — grab the stream, stop it immediately,
 * then enumerate. The overlay's own capture (Task 7) opens the mic for real
 * when dictation starts; this call is only to read the device list.
 */
export function MicPicker({ value, onChange }: MicPickerProps): React.JSX.Element {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((t) => t.stop());
        return navigator.mediaDevices.enumerateDevices();
      })
      .then((all) => {
        if (cancelled) return;
        setDevices(all.filter((d) => d.kind === 'audioinput'));
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('MicPicker: getUserMedia failed:', err);
        setError(PERMISSION_HINT);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="field">
      <label>Micro</label>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Mặc định của hệ thống</option>
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || 'Micro không tên'}
          </option>
        ))}
      </select>
      {error && <div className="hint error-text">{error}</div>}
    </div>
  );
}
