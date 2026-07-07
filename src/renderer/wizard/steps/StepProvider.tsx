import React, { useEffect, useState } from 'react';
import type { CorrectionProvider } from '../../../shared/types';
import { KeyField, type ValidationStatus } from '../../settings/components/KeyField';

interface StepProviderProps {
  provider: CorrectionProvider;
  onProviderChange: (provider: CorrectionProvider) => void;
  anthropicKey: string;
  onAnthropicKeyChange: (value: string) => void;
  hasAnthropicKey: boolean;
  openaiBaseUrl: string;
  onOpenaiBaseUrlChange: (value: string) => void;
  openaiModel: string;
  onOpenaiModelChange: (value: string) => void;
  openaiKey: string;
  onOpenaiKeyChange: (value: string) => void;
  hasOpenaiKey: boolean;
  onCanContinueChange: (ok: boolean) => void;
}

interface RadioCardProps {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description: string;
  badge?: string;
  children?: React.ReactNode;
}

function RadioCard({
  selected,
  onSelect,
  title,
  description,
  badge,
  children,
}: RadioCardProps): React.JSX.Element {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      className={`provider-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <div className="provider-card-head">
        <span className="provider-card-title">{title}</span>
        {badge && <span className="badge ok">{badge}</span>}
      </div>
      <div className="provider-card-desc">{description}</div>
      {selected && children && <div className="provider-card-expand">{children}</div>}
    </div>
  );
}

/**
 * Step 2: pick the correction/translation engine. Gate: claude-code is always
 * ready; anthropic-api needs a validating (or already-saved) key; the custom
 * endpoint just needs a base URL typed in (it can't be probed without one).
 */
export function StepProvider({
  provider,
  onProviderChange,
  anthropicKey,
  onAnthropicKeyChange,
  hasAnthropicKey,
  openaiBaseUrl,
  onOpenaiBaseUrlChange,
  openaiModel,
  onOpenaiModelChange,
  openaiKey,
  onOpenaiKeyChange,
  hasOpenaiKey,
  onCanContinueChange,
}: StepProviderProps): React.JSX.Element {
  const [anthropicStatus, setAnthropicStatus] = useState<ValidationStatus>('idle');

  useEffect(() => {
    if (provider === 'claude-code') {
      onCanContinueChange(true);
    } else if (provider === 'anthropic-api') {
      onCanContinueChange(
        anthropicStatus === 'ok' || (hasAnthropicKey && anthropicKey.trim() === ''),
      );
    } else {
      onCanContinueChange(openaiBaseUrl.trim().length > 0);
    }
  }, [provider, anthropicStatus, hasAnthropicKey, anthropicKey, openaiBaseUrl, onCanContinueChange]);

  return (
    <div className="wizard-step">
      <h1>Chọn bộ sửa câu &amp; dịch</h1>
      <div role="radiogroup" aria-label="Bộ sửa câu và dịch" className="provider-cards">
        <RadioCard
          selected={provider === 'claude-code'}
          onSelect={() => onProviderChange('claude-code')}
          title="Claude Code trên máy"
          badge="Không cần API key"
          description="Dùng tài khoản Claude Code đã đăng nhập — ~10 giây/câu (model Haiku)."
        />
        <RadioCard
          selected={provider === 'anthropic-api'}
          onSelect={() => onProviderChange('anthropic-api')}
          title="Anthropic API"
          description="Nhanh (~2-3 giây/câu) — cần API key trả phí."
        >
          <KeyField
            kind="anthropic"
            label="Anthropic API key"
            value={anthropicKey}
            onChange={onAnthropicKeyChange}
            onStatusChange={setAnthropicStatus}
            placeholder={hasAnthropicKey ? '•••••••• (đã lưu — nhập để thay)' : 'Dán key vào đây'}
            hint={
              <>
                Đăng ký tại{' '}
                <a href="https://console.anthropic.com/" target="_blank" rel="noreferrer">
                  console.anthropic.com
                </a>
                .
              </>
            }
          />
        </RadioCard>
        <RadioCard
          selected={provider === 'openai-compatible'}
          onSelect={() => onProviderChange('openai-compatible')}
          title="API tùy chỉnh (Groq, OpenRouter…)"
          description="Nhanh nhất (~1 giây) — cần URL + key."
        >
          <div className="field">
            <label>Base URL</label>
            <input
              type="text"
              placeholder="https://api.groq.com/openai/v1"
              value={openaiBaseUrl}
              onChange={(e) => onOpenaiBaseUrlChange(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Model</label>
            <input
              type="text"
              placeholder="llama-3.3-70b-versatile"
              value={openaiModel}
              onChange={(e) => onOpenaiModelChange(e.target.value)}
            />
          </div>
          <div className="field">
            <label>API key</label>
            <input
              type="password"
              placeholder={
                hasOpenaiKey
                  ? '•••••••• (đã lưu — nhập để thay)'
                  : 'Dán key vào đây (Ollama local để trống)'
              }
              value={openaiKey}
              onChange={(e) => onOpenaiKeyChange(e.target.value)}
            />
          </div>
        </RadioCard>
      </div>
    </div>
  );
}
