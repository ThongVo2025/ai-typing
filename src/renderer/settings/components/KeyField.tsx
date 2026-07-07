import React, { useEffect, useRef, useState } from 'react';
import type { KeyKind } from '../../../shared/types';

export type ValidationStatus = 'idle' | 'checking' | 'ok' | 'bad';

const DEBOUNCE_MS = 600;

interface KeyFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  kind: KeyKind;
  placeholder: string;
  hint?: React.ReactNode;
  /** Wizard steps use this to gate "Tiếp tục" on the live validation status. */
  onStatusChange?: (status: ValidationStatus) => void;
}

function StatusBadge({ status }: { status: ValidationStatus }): React.JSX.Element | null {
  if (status === 'checking') return <span className="badge unknown">Đang kiểm tra…</span>;
  if (status === 'ok') return <span className="badge ok">Hợp lệ ✓</span>;
  if (status === 'bad') return <span className="badge bad">Không hợp lệ</span>;
  return null; // idle — nothing shown
}

/**
 * Password input that validates the typed value against the real API,
 * debounced 600ms after the last keystroke. Never echoes a stored key back —
 * the parent always passes '' plus a "(đã lưu — nhập để thay)" placeholder
 * for an already-saved key, exactly like the old plain inputs did.
 */
export function KeyField({
  label,
  value,
  onChange,
  kind,
  placeholder,
  hint,
  onStatusChange,
}: KeyFieldProps): React.JSX.Element {
  const [status, setStatus] = useState<ValidationStatus>('idle');
  const [reason, setReason] = useState<string | undefined>(undefined);
  // Bumped on every value change; a response only applies if it's still current —
  // guards against a slow earlier request resolving after a faster later one.
  const requestId = useRef(0);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    // cancelled guards the unmount case (clearTimeout only stops requests that
    // haven't FIRED yet — an in-flight invoke would still setState after
    // unmount); requestId guards out-of-order responses between keystrokes.
    let cancelled = false;
    const id = ++requestId.current;
    const trimmed = value.trim();
    if (!trimmed) {
      setStatus('idle');
      setReason(undefined);
      return;
    }
    setStatus('checking');
    setReason(undefined);
    const timer = setTimeout(() => {
      window.settingsApi
        .validateKeyValue({ kind, value: trimmed })
        .then((res) => {
          if (cancelled || id !== requestId.current) return; // stale — superseded or unmounted
          setStatus(res.ok ? 'ok' : 'bad');
          setReason(res.ok ? undefined : res.reason);
        })
        .catch((err) => {
          if (cancelled || id !== requestId.current) return;
          setStatus('bad');
          setReason(err instanceof Error ? err.message : undefined);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, kind]);

  return (
    <div className="field">
      <label>
        {label} <StatusBadge status={status} />
      </label>
      <input
        type="password"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {status === 'bad' && reason && <div className="error-text">{reason}</div>}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
