import React, { useEffect, useState } from 'react';
import type { HotkeyFiredPayload } from '../../../shared/types';

interface StepHotkeyProps {
  /** Notifies WizardApp so StepDone's checklist can show "đã thử" (monotonic for the session). */
  onFired: () => void;
}

/**
 * Step 4: live hotkey test. Mount turns on main's hotkey-test-mode flag (fires
 * route here instead of toggling a real dictation session); unmount always
 * turns it back off — this is one of three places that clear it, see the
 * main-process 'closed' safety net in windows.ts and the WizardComplete
 * handler in ipc.ts for the other two.
 */
export function StepHotkey({ onFired }: StepHotkeyProps): React.JSX.Element {
  const [fired, setFired] = useState<HotkeyFiredPayload | null>(null);

  useEffect(() => {
    window.settingsApi.hotkeyTestMode(true);
    const off = window.settingsApi.onHotkeyFired((payload) => {
      setFired(payload);
      onFired();
    });
    return () => {
      off();
      window.settingsApi.hotkeyTestMode(false);
    };
  }, [onFired]);

  return (
    <div className="wizard-step">
      <h1>Thử phím tắt</h1>
      <div className={`hotkey-demo${fired ? ' hit' : ''}`}>
        <div className="hotkey-demo-key">Ctrl</div>
      </div>
      <p className="hotkey-demo-caption">
        {fired ? (
          <>🎉 Bắt được rồi! ({fired.via === 'double-ctrl' ? 'Ctrl ×2' : 'tổ hợp phím'})</>
        ) : (
          <>
            Gõ nhanh <b>Ctrl</b> 2 lần — thử ngay đi!
          </>
        )}
      </p>
      <p className="hint">Esc để hủy giữa chừng khi đang ghi âm.</p>
    </div>
  );
}
