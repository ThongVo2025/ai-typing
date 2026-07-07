import React, { useCallback, useEffect, useState } from 'react';
import type { CorrectionProvider, PublicSettings, SettingsUpdate } from '../../shared/types';
import iconUrl from '../assets/icon.png';
import { StepDone } from './steps/StepDone';
import { StepHotkey } from './steps/StepHotkey';
import { StepMicTest } from './steps/StepMicTest';
import { StepProvider } from './steps/StepProvider';
import { StepWelcomeKey } from './steps/StepWelcomeKey';

type StepId = 'welcome-key' | 'provider' | 'mic' | 'hotkey' | 'done';
const ORDER: StepId[] = ['welcome-key', 'provider', 'mic', 'hotkey', 'done'];

/**
 * Step machine + all field state. Fields live here (not in the step
 * components) so "Tiếp tục" can persist exactly the current step's data via
 * settingsApi.setSettings() before advancing — that's what makes quitting
 * mid-wizard and reopening it resume with the fields prefilled below.
 */
export function WizardApp(): React.JSX.Element {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [stepIndex, setStepIndex] = useState(0);

  // Step 1 — Deepgram key.
  const [deepgramKeyDraft, setDeepgramKeyDraft] = useState('');
  const [welcomeKeyOk, setWelcomeKeyOk] = useState(false);

  // Step 2 — correction provider.
  const [provider, setProvider] = useState<CorrectionProvider>('claude-code');
  const [anthropicKeyDraft, setAnthropicKeyDraft] = useState('');
  const [openaiBaseUrlDraft, setOpenaiBaseUrlDraft] = useState('');
  const [openaiModelDraft, setOpenaiModelDraft] = useState('');
  const [openaiKeyDraft, setOpenaiKeyDraft] = useState('');
  const [providerOk, setProviderOk] = useState(false);

  // Step 3 — mic test.
  const [micDeviceId, setMicDeviceId] = useState('');
  const [micHeard, setMicHeard] = useState(false);

  // Step 4 — hotkey test.
  const [hotkeyTested, setHotkeyTested] = useState(false);
  const handleHotkeyFired = useCallback(() => setHotkeyTested(true), []);

  // Step 5 — done.
  const [autoLaunch, setAutoLaunch] = useState(true);

  useEffect(() => {
    window.settingsApi.getSettings().then((s) => {
      setSettings(s);
      setProvider(s.correctionProvider);
      setOpenaiBaseUrlDraft(s.openaiBaseUrl);
      setOpenaiModelDraft(s.openaiModel);
      setMicDeviceId(s.micDeviceId ?? '');
      setAutoLaunch(s.autoLaunch);
    });
  }, []);

  if (!settings) return <div className="wizard-loading">Đang tải…</div>;

  const stepId = ORDER[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepId === 'done';
  const canContinue =
    stepId === 'welcome-key' ? welcomeKeyOk : stepId === 'provider' ? providerOk : true;

  const refreshSettings = async (): Promise<void> => {
    const fresh = await window.settingsApi.getSettings();
    setSettings(fresh);
  };

  const persistCurrentStep = async (): Promise<void> => {
    if (stepId === 'welcome-key') {
      if (deepgramKeyDraft.trim()) {
        await window.settingsApi.setSettings({ deepgramKey: deepgramKeyDraft.trim() });
        setDeepgramKeyDraft('');
        await refreshSettings();
      }
    } else if (stepId === 'provider') {
      const patch: SettingsUpdate = { correctionProvider: provider };
      if (provider === 'anthropic-api' && anthropicKeyDraft.trim()) {
        patch.anthropicKey = anthropicKeyDraft.trim();
      }
      if (provider === 'openai-compatible') {
        patch.openaiBaseUrl = openaiBaseUrlDraft;
        patch.openaiModel = openaiModelDraft;
        if (openaiKeyDraft.trim()) patch.openaiKey = openaiKeyDraft.trim();
      }
      await window.settingsApi.setSettings(patch);
      setAnthropicKeyDraft('');
      setOpenaiKeyDraft('');
      await refreshSettings();
    } else if (stepId === 'mic') {
      if (micDeviceId !== (settings.micDeviceId ?? '')) {
        await window.settingsApi.setSettings({ micDeviceId });
        await refreshSettings();
      }
    }
    // 'hotkey' and 'done' persist nothing here — 'done' has its own "Hoàn tất" action.
  };

  const goNext = async (): Promise<void> => {
    await persistCurrentStep();
    setStepIndex((i) => Math.min(i + 1, ORDER.length - 1));
  };

  const goBack = (): void => {
    setStepIndex((i) => Math.max(i - 1, 0));
  };

  const handleComplete = async (): Promise<void> => {
    await window.settingsApi.setSettings({ autoLaunch });
    await window.settingsApi.wizardComplete();
  };

  return (
    <div className="wizard">
      <header className="wizard-header">
        <img src={iconUrl} width={28} height={28} alt="" />
        <div className="wizard-dots" role="presentation">
          {ORDER.map((id, i) => (
            <span
              key={id}
              className={`wizard-dot${i === stepIndex ? ' active' : ''}${i < stepIndex ? ' done' : ''}`}
            />
          ))}
        </div>
      </header>
      <main className="wizard-body">
        {stepId === 'welcome-key' && (
          <StepWelcomeKey
            deepgramKey={deepgramKeyDraft}
            onDeepgramKeyChange={setDeepgramKeyDraft}
            hasDeepgramKey={settings.hasDeepgramKey}
            onCanContinueChange={setWelcomeKeyOk}
          />
        )}
        {stepId === 'provider' && (
          <StepProvider
            provider={provider}
            onProviderChange={setProvider}
            anthropicKey={anthropicKeyDraft}
            onAnthropicKeyChange={setAnthropicKeyDraft}
            hasAnthropicKey={settings.hasAnthropicKey}
            openaiBaseUrl={openaiBaseUrlDraft}
            onOpenaiBaseUrlChange={setOpenaiBaseUrlDraft}
            openaiModel={openaiModelDraft}
            onOpenaiModelChange={setOpenaiModelDraft}
            openaiKey={openaiKeyDraft}
            onOpenaiKeyChange={setOpenaiKeyDraft}
            hasOpenaiKey={settings.hasOpenaiKey}
            onCanContinueChange={setProviderOk}
          />
        )}
        {stepId === 'mic' && (
          <StepMicTest
            micDeviceId={micDeviceId}
            onMicDeviceIdChange={setMicDeviceId}
            onHeardChange={setMicHeard}
          />
        )}
        {stepId === 'hotkey' && <StepHotkey onFired={handleHotkeyFired} />}
        {stepId === 'done' && (
          <StepDone
            hasDeepgramKey={settings.hasDeepgramKey}
            correctionProvider={settings.correctionProvider}
            micHeard={micHeard}
            hotkeyTested={hotkeyTested}
            autoLaunch={autoLaunch}
            onAutoLaunchChange={setAutoLaunch}
            onComplete={handleComplete}
          />
        )}
      </main>
      <footer className="wizard-footer">
        {!isFirst && !isLast && (
          <button type="button" className="link-button" onClick={goBack}>
            Quay lại
          </button>
        )}
        <div className="wizard-footer-spacer" />
        {stepId === 'mic' && (
          <button type="button" className="link-button wizard-skip" onClick={() => void goNext()}>
            Bỏ qua
          </button>
        )}
        {!isLast && (
          <button
            type="button"
            className="primary wizard-next"
            disabled={!canContinue}
            onClick={() => void goNext()}
          >
            Tiếp tục
          </button>
        )}
      </footer>
    </div>
  );
}
