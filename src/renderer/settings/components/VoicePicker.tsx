import React, { useState } from 'react';
import { AURA2_VOICES } from '../../../shared/voices';

interface VoicePickerProps {
  value: string;
  onChange: (voice: string) => void;
  hasDeepgramKey: boolean;
}

const PREVIEW_FAILED_HINT = 'Nghe thử thất bại — kiểm tra Deepgram key';

export function VoicePicker({ value, onChange, hasDeepgramKey }: VoicePickerProps): React.JSX.Element {
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');

  const preview = async () => {
    setError('');
    setPlaying(true);
    try {
      const buf = await window.settingsApi.ttsPreview({ voice: value });
      const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
      const audio = new Audio(url);
      const cleanup = () => {
        URL.revokeObjectURL(url);
        setPlaying(false);
      };
      audio.onended = cleanup;
      audio.onerror = () => {
        cleanup();
        setError(PREVIEW_FAILED_HINT);
      };
      await audio.play();
    } catch (err) {
      console.error('VoicePicker: preview failed:', err);
      setPlaying(false);
      setError(PREVIEW_FAILED_HINT);
    }
  };

  return (
    <div className="field">
      <label>Giọng đọc lại (TTS)</label>
      <div className="row">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {AURA2_VOICES.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void preview()} disabled={playing || !hasDeepgramKey}>
          {playing ? 'Đang đọc…' : '▶ Nghe thử'}
        </button>
      </div>
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}
