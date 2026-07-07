import React, { useEffect, useState } from 'react';
import { KeyField, type ValidationStatus } from '../../settings/components/KeyField';
import iconUrl from '../../assets/icon.png';

interface StepWelcomeKeyProps {
  deepgramKey: string;
  onDeepgramKeyChange: (value: string) => void;
  hasDeepgramKey: boolean;
  onCanContinueChange: (ok: boolean) => void;
}

/**
 * Step 1: pitch the app + collect the one key it can't run without. Gate: the
 * typed key validates OK, or (field left empty) a key was already saved from
 * a previous visit to this step.
 */
export function StepWelcomeKey({
  deepgramKey,
  onDeepgramKeyChange,
  hasDeepgramKey,
  onCanContinueChange,
}: StepWelcomeKeyProps): React.JSX.Element {
  const [status, setStatus] = useState<ValidationStatus>('idle');

  useEffect(() => {
    const canContinue = status === 'ok' || (hasDeepgramKey && deepgramKey.trim() === '');
    onCanContinueChange(canContinue);
  }, [status, hasDeepgramKey, deepgramKey, onCanContinueChange]);

  return (
    <div className="wizard-step">
      <img src={iconUrl} width={64} height={64} alt="" className="wizard-step-logo" />
      <h1>Nói tiếng Anh — AI Typing gõ hộ bạn</h1>
      <p className="wizard-pitch">
        Bấm phím tắt trong bất kỳ ứng dụng nào, nói một câu tiếng Anh — app chuyển thành chữ, sửa
        ngữ pháp, chèn vào đúng chỗ con trỏ và đọc lại cho bạn luyện nghe.
      </p>
      <KeyField
        kind="deepgram"
        label="Deepgram API key (nhận dạng giọng nói + đọc câu)"
        value={deepgramKey}
        onChange={onDeepgramKeyChange}
        onStatusChange={setStatus}
        placeholder={hasDeepgramKey ? '•••••••• (đã lưu — nhập để thay)' : 'Dán key vào đây'}
        hint={
          <>
            Chưa có key?{' '}
            <a href="https://console.deepgram.com/signup" target="_blank" rel="noreferrer">
              Đăng ký miễn phí (tặng $200 credit, không cần thẻ)
            </a>
            .
          </>
        }
      />
    </div>
  );
}
