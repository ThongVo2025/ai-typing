import React, { useEffect, useState } from 'react';
import type {
  CorrectionProvider,
  InsertMode,
  KeyValidationResult,
  PublicSettings,
} from '../../shared/types';
import iconUrl from '../assets/icon.png';
import { AboutFooter } from './components/AboutFooter';
import { HotkeyRecorder } from './components/HotkeyRecorder';
import { KeyField } from './components/KeyField';
import { MicPicker } from './components/MicPicker';
import { VoicePicker } from './components/VoicePicker';

type Validation = 'unknown' | 'checking' | 'ok' | 'bad';

function Badge({ state }: { state: Validation }): React.JSX.Element {
  if (state === 'ok') return <span className="badge ok">Hợp lệ ✓</span>;
  if (state === 'bad') return <span className="badge bad">Không hợp lệ</span>;
  if (state === 'checking') return <span className="badge unknown">Đang kiểm tra…</span>;
  return <span className="badge unknown">Chưa kiểm tra</span>;
}

export function SettingsApp(): React.JSX.Element {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [deepgramKey, setDeepgramKey] = useState('');
  const [anthropicKey, setAnthropicKey] = useState('');
  const [dgState, setDgState] = useState<Validation>('unknown');
  const [ccState, setCcState] = useState<Validation>('unknown');
  const [oaState, setOaState] = useState<Validation>('unknown');
  const [openaiKey, setOpenaiKey] = useState('');
  const [validateErrors, setValidateErrors] = useState<string[]>([]);
  const [hotkey, setHotkey] = useState('');
  const [hotkeyError, setHotkeyError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    window.settingsApi.getSettings().then((s) => {
      setSettings(s);
      setHotkey(s.hotkey);
    });
  }, []);

  if (!settings) return <div className="settings">Đang tải…</div>;

  const update = (patch: Partial<PublicSettings>) => {
    setSettings({ ...settings, ...patch });
    setSaved(false);
  };

  const save = async () => {
    // Clear any previous hotkey error up front — reverting the recorder to the
    // saved value skips the applyHotkey branch, and the stale error would
    // otherwise stick around forever.
    setHotkeyError('');
    // Apply the hotkey FIRST: if it fails to register, bail out before
    // touching the store so a bad hotkey never leaves settings half-saved.
    if (hotkey !== settings.hotkey) {
      const res = await window.settingsApi.applyHotkey(hotkey);
      if (!res.ok) {
        setHotkeyError(res.reason ?? 'Không đăng ký được phím tắt này.');
        return; // nothing persisted
      }
    }
    await window.settingsApi.setSettings({
      insertMode: settings.insertMode,
      ttsEnabled: settings.ttsEnabled,
      autoLaunch: settings.autoLaunch,
      ttsVoice: settings.ttsVoice,
      insertionStrategy: settings.insertionStrategy,
      correctionProvider: settings.correctionProvider,
      claudeCodeModel: settings.claudeCodeModel,
      openaiBaseUrl: settings.openaiBaseUrl,
      openaiModel: settings.openaiModel,
      toastDurationMs: settings.toastDurationMs,
      micDeviceId: settings.micDeviceId,
      ...(deepgramKey.trim() ? { deepgramKey: deepgramKey.trim() } : {}),
      ...(anthropicKey.trim() ? { anthropicKey: anthropicKey.trim() } : {}),
      ...(openaiKey.trim() ? { openaiKey: openaiKey.trim() } : {}),
    });
    const fresh = await window.settingsApi.getSettings();
    setSettings(fresh);
    setHotkey(fresh.hotkey);
    setDeepgramKey('');
    setAnthropicKey('');
    setOpenaiKey('');
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const validate = async () => {
    setDgState('checking');
    setCcState('checking');
    setOaState('checking');
    setValidateErrors([]);
    const res: KeyValidationResult = await window.settingsApi.validateKeys();
    setDgState(res.deepgram ? 'ok' : 'bad');
    setCcState(res.claudeCode ? 'ok' : 'bad');
    setOaState(res.openai ? 'ok' : 'bad');
    setValidateErrors(res.errors);
  };

  return (
    <div className="settings">
      <div className="header-row">
        <img src={iconUrl} width={28} height={28} alt="" />
        <h1>AI Typing — Cài đặt</h1>
      </div>
      <div className="subtitle">
        Bấm <b>{settings.hotkey}</b> hoặc <b>gõ nhanh Ctrl 2 lần</b> trong bất kỳ app nào để bắt
        đầu nói.
      </div>
      <div className="section-nav">
        <a href="#section-connect">Kết nối</a> · <a href="#section-behavior">Hành vi</a> ·{' '}
        <a href="#section-usage">Cách dùng</a>
      </div>

      <section id="section-connect">
        <h2>1. API keys</h2>
        <KeyField
          kind="deepgram"
          label="Deepgram API key (nhận dạng giọng nói + đọc câu)"
          value={deepgramKey}
          onChange={(v) => {
            setDeepgramKey(v);
            setSaved(false);
          }}
          placeholder={
            settings.hasDeepgramKey ? '•••••••• (đã lưu — nhập để thay)' : 'Dán key vào đây'
          }
          hint={
            <>
              Chưa có key? Đăng ký miễn phí (tặng $200 credit, không cần thẻ) tại{' '}
              <a href="https://console.deepgram.com/signup" target="_blank" rel="noreferrer">
                console.deepgram.com/signup
              </a>{' '}
              → vào <b>API Keys</b> → <b>Create a New API Key</b>.
            </>
          }
        />
        <div className="field">
          <label>Bộ sửa câu &amp; dịch</label>
          <select
            value={settings.correctionProvider}
            onChange={(e) => update({ correctionProvider: e.target.value as CorrectionProvider })}
          >
            <option value="claude-code">Claude Code trên máy — không cần API key</option>
            <option value="anthropic-api">Anthropic API — cần key, nhanh hơn</option>
            <option value="openai-compatible">API tùy chỉnh (OpenAI-compatible) — Groq, OpenRouter…</option>
          </select>
        </div>
        {settings.correctionProvider === 'openai-compatible' && (
          <>
            <div className="field">
              <label>
                Base URL <Badge state={oaState} />
              </label>
              <input
                type="text"
                placeholder="https://api.groq.com/openai/v1"
                value={settings.openaiBaseUrl}
                onChange={(e) => update({ openaiBaseUrl: e.target.value })}
              />
              <div className="hint">
                Ví dụ: Groq <code>https://api.groq.com/openai/v1</code> (nhanh, có free tier) ·
                OpenRouter <code>https://openrouter.ai/api/v1</code> · DeepSeek{' '}
                <code>https://api.deepseek.com/v1</code> · Ollama local{' '}
                <code>http://localhost:11434/v1</code>
              </div>
            </div>
            <div className="field">
              <label>Model</label>
              <input
                type="text"
                placeholder="llama-3.3-70b-versatile"
                value={settings.openaiModel}
                onChange={(e) => update({ openaiModel: e.target.value })}
              />
            </div>
            <div className="field">
              <label>API key</label>
              <input
                type="password"
                placeholder={
                  settings.hasOpenaiKey
                    ? '•••••••• (đã lưu — nhập để thay)'
                    : 'Dán key vào đây (Ollama local để trống)'
                }
                value={openaiKey}
                onChange={(e) => {
                  setOpenaiKey(e.target.value);
                  setSaved(false);
                }}
              />
            </div>
          </>
        )}
        {settings.correctionProvider === 'claude-code' && (
          <div className="field">
            <label>
              Claude Code CLI <Badge state={ccState} />
            </label>
            <select
              value={settings.claudeCodeModel}
              onChange={(e) => update({ claudeCodeModel: e.target.value })}
            >
              <option value="haiku">Haiku — nhanh nhất (khuyên dùng)</option>
              <option value="sonnet">Sonnet — chậm hơn, sửa kỹ hơn</option>
              <option value="default">Model mặc định của Claude Code</option>
            </select>
            <div className="hint">
              Dùng lệnh <code>claude -p</code> với tài khoản Claude Code bạn đã đăng nhập — mỗi câu
              mất ~10 giây. Muốn nhanh hơn (~1-3 giây), chuyển sang Anthropic API hoặc API tùy
              chỉnh (Groq).
            </div>
          </div>
        )}
        {settings.correctionProvider === 'anthropic-api' && (
          <KeyField
            kind="anthropic"
            label="Anthropic API key (sửa ngữ pháp + dịch)"
            value={anthropicKey}
            onChange={(v) => {
              setAnthropicKey(v);
              setSaved(false);
            }}
            placeholder={
              settings.hasAnthropicKey ? '•••••••• (đã lưu — nhập để thay)' : 'Dán key vào đây'
            }
            hint={
              <>
                Đăng ký tại{' '}
                <a href="https://console.anthropic.com/" target="_blank" rel="noreferrer">
                  console.anthropic.com
                </a>{' '}
                → <b>API Keys</b> → <b>Create Key</b>. Cần nạp tối thiểu $5 credit.
              </>
            }
          />
        )}
        <div className="row">
          <button type="button" className="link-button" onClick={validate} disabled={dgState === 'checking'}>
            Kiểm tra các key đã lưu
          </button>
        </div>
        {validateErrors.length > 0 && (
          <div className="error-text">
            {validateErrors.map((e, i) => (
              <div key={i}>{e}</div>
            ))}
          </div>
        )}
      </section>

      <section id="section-behavior">
        <h2>2. Hành vi</h2>
        <div className="field">
          <label>Nội dung chèn vào app</label>
          <select
            value={settings.insertMode}
            onChange={(e) => update({ insertMode: e.target.value as InsertMode })}
          >
            <option value="corrected-english">Tiếng Anh đã sửa</option>
            <option value="vietnamese-translation">Bản dịch tiếng Việt</option>
          </select>
          <div className="hint">
            Dù chèn tiếng Việt, app vẫn sửa câu tiếng Anh của bạn và lưu lỗi để ôn tập.
          </div>
        </div>
        <div className="field checkbox-row">
          <input
            id="tts"
            type="checkbox"
            checked={settings.ttsEnabled}
            onChange={(e) => update({ ttsEnabled: e.target.checked })}
          />
          <label htmlFor="tts" style={{ marginBottom: 0 }}>
            Đọc lại câu tiếng Anh đã sửa (luyện nghe)
          </label>
        </div>
        <div className="field">
          <div className="checkbox-row">
            <input
              id="autoLaunch"
              type="checkbox"
              checked={settings.autoLaunch}
              onChange={(e) => update({ autoLaunch: e.target.checked })}
            />
            <label htmlFor="autoLaunch" style={{ marginBottom: 0 }}>
              Tự khởi động cùng Windows
            </label>
          </div>
          <div className="hint">
            Chạy ẩn dưới khay hệ thống khi đăng nhập — bấm phím tắt là dùng được ngay.
          </div>
        </div>
        <MicPicker value={settings.micDeviceId ?? ''} onChange={(v) => update({ micDeviceId: v })} />
        <VoicePicker
          value={settings.ttsVoice}
          onChange={(v) => update({ ttsVoice: v })}
          hasDeepgramKey={settings.hasDeepgramKey}
        />
        <div className="field">
          <label>Thời gian hiện thông báo lỗi</label>
          <select
            value={String(settings.toastDurationMs)}
            onChange={(e) => update({ toastDurationMs: Number(e.target.value) })}
          >
            <option value="8000">8 giây</option>
            <option value="12000">12 giây</option>
            <option value="20000">20 giây</option>
            <option value="30000">30 giây</option>
          </select>
          <div className="hint">
            Di chuột lên thông báo để giữ nó lại; bấm ✕ để đóng ngay.
          </div>
        </div>
        <HotkeyRecorder
          value={hotkey}
          onChange={(v) => {
            setHotkey(v);
            setSaved(false);
          }}
          error={hotkeyError}
        />
        <div className="field">
          <label>Cách chèn text</label>
          <select
            value={settings.insertionStrategy}
            onChange={(e) =>
              update({ insertionStrategy: e.target.value as PublicSettings['insertionStrategy'] })
            }
          >
            <option value="clipboard-paste">Nhanh (khuyên dùng)</option>
            <option value="powershell">Tương thích — dùng nếu cách Nhanh không chèn được</option>
          </select>
          <div className="hint">
            <b>Nhanh</b> dùng SendInput (Ctrl+V) — hoạt động với hầu hết ứng dụng.{' '}
            <b>Tương thích</b> dùng PowerShell SendKeys — chậm hơn, nhưng chèn được vào một số ứng
            dụng đặc biệt mà cách Nhanh bỏ lỡ.
          </div>
        </div>
      </section>

      <section id="section-usage">
        <h2>Cách dùng</h2>
        <ol className="onboarding">
          <li>Đặt con trỏ vào ô nhập liệu (chat, email, tài liệu…).</li>
          <li>
            Bấm <b>{settings.hotkey}</b>, nói một câu tiếng Anh, bấm lại để kết thúc (Esc để hủy).
          </li>
          <li>App sửa câu rồi tự chèn vào chỗ bạn đang gõ; lỗi được lưu để ôn tập.</li>
        </ol>
      </section>

      <AboutFooter />

      <div className="save-bar">
        <button className="primary" onClick={save}>
          Lưu cài đặt
        </button>
        {saved && <span className="save-status">Đã lưu ✓</span>}
      </div>
    </div>
  );
}
