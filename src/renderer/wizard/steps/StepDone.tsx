import React, { useState } from 'react';
import type { CorrectionProvider } from '../../../shared/types';

interface StepDoneProps {
  hasDeepgramKey: boolean;
  correctionProvider: CorrectionProvider;
  micHeard: boolean;
  hotkeyTested: boolean;
  autoLaunch: boolean;
  onAutoLaunchChange: (value: boolean) => void;
  onComplete: () => Promise<void>;
}

const PROVIDER_LABELS: Record<CorrectionProvider, string> = {
  'claude-code': 'Claude Code trên máy',
  'anthropic-api': 'Anthropic API',
  'openai-compatible': 'API tùy chỉnh (OpenAI-compatible)',
};

/** Step 5: recap + auto-launch preference + the final "Hoàn tất" action. */
export function StepDone({
  hasDeepgramKey,
  correctionProvider,
  micHeard,
  hotkeyTested,
  autoLaunch,
  onAutoLaunchChange,
  onComplete,
}: StepDoneProps): React.JSX.Element {
  const [finishing, setFinishing] = useState(false);

  const handleFinish = async () => {
    setFinishing(true);
    try {
      await onComplete();
    } catch (err) {
      console.error('StepDone: wizard complete failed:', err);
      setFinishing(false);
    }
  };

  return (
    <div className="wizard-step">
      <h1>Sẵn sàng rồi!</h1>
      <ul className="wizard-checklist">
        <li>{hasDeepgramKey ? '✓' : '–'} Deepgram key</li>
        <li>✓ Bộ sửa câu: {PROVIDER_LABELS[correctionProvider]}</li>
        <li>{micHeard ? '✓' : '–'} Micro</li>
        <li>{hotkeyTested ? '✓' : '–'} Phím tắt đã thử</li>
      </ul>
      <div className="field checkbox-row">
        <input
          id="wizard-autolaunch"
          type="checkbox"
          checked={autoLaunch}
          onChange={(e) => onAutoLaunchChange(e.target.checked)}
        />
        <label htmlFor="wizard-autolaunch" style={{ marginBottom: 0 }}>
          Tự khởi động cùng Windows
        </label>
      </div>
      <button type="button" className="primary wizard-finish" onClick={handleFinish} disabled={finishing}>
        {finishing ? 'Đang hoàn tất…' : 'Hoàn tất'}
      </button>
    </div>
  );
}
