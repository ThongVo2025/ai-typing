import React, { useState } from 'react';

const DEFAULT_ACCELERATOR = 'Control+Alt+Space';

interface HotkeyRecorderProps {
  value: string;
  onChange: (accelerator: string) => void;
  error?: string;
}

/**
 * Physical-key -> Electron accelerator token. Uses e.code (the PHYSICAL key),
 * not e.key, so Vietnamese IMEs (Unikey/EVKey) remapping the logical character
 * can't corrupt the recorded combo.
 *
 * Restricted to letters/digits/F-keys/Space on purpose: punctuation
 * accelerators can't satisfy both trigger paths at once — Electron's
 * globalShortcut wants a literal char like ',' while hotkeys.ts' low-level
 * hook (KEY_MAP) wants a named code like COMMA. Keeping the recorder to keys
 * both paths agree on avoids ever producing a hotkey that only half-works.
 */
function toAccelerator(e: React.KeyboardEvent): string | null {
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super']
    .filter(Boolean) as string[];
  const code = e.code; // PHYSICAL key — immune to IME remapping
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-2])$/.test(code)) key = code;
  else if (code === 'Space') key = 'Space';
  if (!key) return null; // modifier-only or unsupported -> keep recording, show partial chips
  if (mods.length === 0 && !key.startsWith('F')) return null; // bare letters/digits = footgun
  return [...mods, key].join('+');
}

/** Live modifier chips while recording, shown before the final key lands. */
function liveModifierChips(e: React.KeyboardEvent): string[] {
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(
    Boolean,
  ) as string[];
}

function chipLabel(part: string): string {
  return part === 'Control' ? 'Ctrl' : part;
}

export function HotkeyRecorder({ value, onChange, error }: HotkeyRecorderProps): React.JSX.Element {
  const [recording, setRecording] = useState(false);
  const [partial, setPartial] = useState<string[]>([]);

  const stopRecording = (target: HTMLElement) => {
    setRecording(false);
    setPartial([]);
    target.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Must never reach the OS/IME — this div is the only thing "editable" here.
    e.preventDefault();
    e.stopPropagation();

    if (e.code === 'Escape') {
      stopRecording(e.currentTarget); // cancel: keep old value
      return;
    }

    const accelerator = toAccelerator(e);
    if (accelerator) {
      onChange(accelerator);
      stopRecording(e.currentTarget);
      return;
    }

    setPartial(liveModifierChips(e));
  };

  return (
    <div className="field">
      <label>Phím tắt</label>
      <div
        className={`hotkey-recorder${recording ? ' recording' : ''}`}
        tabIndex={0}
        role="button"
        aria-label="Phím tắt — bấm vào đây rồi nhấn tổ hợp phím mới"
        onFocus={() => setRecording(true)}
        onBlur={() => {
          setRecording(false);
          setPartial([]);
        }}
        onKeyDown={handleKeyDown}
      >
        {recording ? (
          <span className="hotkey-recording-label">
            {partial.map((p, i) => (
              <span key={i} className="hotkey-chip">
                {p}
              </span>
            ))}
            <span className="hotkey-hint-inline">Nhấn tổ hợp phím… (Esc để hủy)</span>
          </span>
        ) : (
          <>
            {value.split('+').map((part, i) => (
              <span key={i} className="hotkey-chip">
                {chipLabel(part)}
              </span>
            ))}
            <span className="hotkey-hint-inline">Bấm vào đây rồi nhấn tổ hợp phím mới</span>
          </>
        )}
      </div>
      <div className="hotkey-recorder-row">
        <button
          type="button"
          className="link-button"
          onClick={() => onChange(DEFAULT_ACCELERATOR)}
        >
          Đặt lại mặc định
        </button>
      </div>
      <div className="hint">Gõ nhanh Ctrl 2 lần luôn hoạt động, không cần cấu hình.</div>
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}
