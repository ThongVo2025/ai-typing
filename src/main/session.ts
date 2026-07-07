import { shell } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { CorrectionResult, SessionStateName } from '../shared/types';
import { correctTranscriptViaClaudeCode } from './claude-code-processor';
import { correctTranscript } from './claude-processor';
import { setEscapeActive } from './hotkeys';
import { insertText } from './inserter';
import { appendLogEntry } from './learning-log';
import log from './logger';
import { correctTranscriptViaOpenAI } from './openai-processor';
import { getAnthropicKey, getAppSettings, getDeepgramKey, getOpenaiKey } from './settings';
import { SttSession, type SttCallbacks } from './stt-deepgram';
import * as sttWarm from './stt-warm';
import { synthesize } from './tts-deepgram';
import { getOverlayWindow, hideOverlay, showOverlay } from './windows';

const slog = log.scope('session');

const ERROR_OVERLAY_MS = 6000; // time to read the error card and reach the "Mở Cài đặt" button
/** Two hotkey events closer than this are treated as one press (anxious double-tap). */
const TOGGLE_DEBOUNCE_MS = 350;
/** Cap for audio buffered while the Deepgram socket is still connecting (~15s at 100ms/frame). */
const MAX_PENDING_CHUNKS = 150;
/** A forgotten open mic is a privacy and cost hazard — auto-cancel long recordings. */
const RECORDING_MAX_MS = 90_000;
const WATCHDOG_TICK_MS = 5_000;
/** Fallback if the renderer never reports TtsEnded (crashed tab, dropped IPC, ...); the 45s
 *  speaking watchdog deadline is the outer belt behind this. */
const TTS_PLAYBACK_TIMEOUT_MS = 30_000;

class VoiceSession {
  private state: SessionStateName = 'idle';
  private stt: SttSession | null = null;
  /** Increments on every start/cancel so stale async work can detect it's been superseded. */
  private generation = 0;
  private hideTimer: NodeJS.Timeout | null = null;
  private sttStartedAt = 0;
  private lastToggleAt = 0;
  /** Mic starts before the Deepgram socket is open — frames wait here, so no words are lost. */
  private pendingChunks: ArrayBuffer[] = [];
  private recordingLimitTimer: NodeJS.Timeout | null = null;
  /** Timestamp of the last setState() call — the watchdog measures time-in-state from this. */
  private stateSince = Date.now();
  /** Set inside scheduleHide — lets onToastHover(false) resume the REMAINING time instead of a fixed grace window. */
  private hideAt = 0;
  /** Resolves the in-flight speaking-block wait (see waitForTtsPlayback), if one is pending. */
  private ttsEndedResolve: (() => void) | null = null;
  private ttsEndedTimer: NodeJS.Timeout | null = null;
  /** A state stuck past its deadline means some async step hung — self-cancel rather than freeze the app. */
  private static readonly STATE_DEADLINES_MS: Partial<Record<SessionStateName, number>> = {
    connecting: 15_000,
    finalizing: 12_000,
    correcting: 150_000, // > claude-code's 90s CLI timeout, with margin
    inserting: 15_000,
    speaking: 45_000,
    // recording covered by RECORDING_MAX_MS; idle/error exempt
  };

  constructor() {
    setInterval(() => this.watchdogTick(), WATCHDOG_TICK_MS).unref();
  }

  private watchdogTick(): void {
    const deadline = VoiceSession.STATE_DEADLINES_MS[this.state];
    if (deadline === undefined || Date.now() - this.stateSince <= deadline) return;
    slog.error(`watchdog: state '${this.state}' stuck for over ${deadline}ms — force-cancelling`);
    this.generation++;
    this.stt?.abort();
    this.stt = null;
    this.clearRecordingLimit();
    this.pendingChunks = [];
    this.send(IPC.MicStop);
    this.send(IPC.TtsStop);
    this.setState('error', 'Phiên bị treo — đã tự hủy');
    this.scheduleIdle(this.generation, ERROR_OVERLAY_MS);
    sttWarm.warmUp(); // end-of-session (forced) — re-warm for the next dictation
  }

  /** Hotkey pressed: start when idle, stop-and-process when recording, feedback while busy. */
  toggle(): void {
    const now = Date.now();
    if (now - this.lastToggleAt < TOGGLE_DEBOUNCE_MS) return;
    this.lastToggleAt = now;

    if (this.state === 'idle' || this.state === 'error') {
      void this.start();
    } else if (this.state === 'recording' || this.state === 'connecting') {
      void this.stopAndProcess();
    } else {
      // finalizing/correcting/inserting/speaking — never ignore the user silently:
      // surface what's happening and how to bail out.
      showOverlay();
      this.send(IPC.SessionState, {
        state: this.state,
        message: 'Đang xử lý câu trước — bấm Esc để hủy',
      });
    }
  }

  /** Esc pressed while a session is active. */
  cancel(): void {
    if (this.state === 'idle') return;
    this.generation++;
    this.clearHideTimer();
    this.clearRecordingLimit();
    this.stt?.abort();
    this.stt = null;
    this.pendingChunks = [];
    this.send(IPC.MicStop);
    this.send(IPC.TtsStop);
    this.setState('idle');
    hideOverlay();
    sttWarm.warmUp(); // end-of-session (cancel) — re-warm for the next dictation
  }

  onAudioChunk(chunk: ArrayBuffer): void {
    if (this.stt) {
      this.stt.sendChunk(chunk);
    } else if (this.state === 'connecting' && this.pendingChunks.length < MAX_PENDING_CHUNKS) {
      this.pendingChunks.push(chunk);
    }
  }

  /** Mouse over the toast pauses auto-hide; leaving resumes the REMAINING time (min 1.5s). */
  onToastHover(hovering: boolean): void {
    if (hovering) {
      this.clearHideTimer();
    } else if (this.state === 'idle') {
      this.scheduleHide(this.generation, Math.max(this.hideAt - Date.now(), 1500));
    }
  }

  onToastDismiss(): void {
    this.clearHideTimer();
    if (this.state === 'idle') hideOverlay();
  }

  /** Renderer reports TTS playback finished: natural end, playback error, or a TtsStop-triggered stop. */
  onTtsEnded(): void {
    this.resolveTtsPlayback();
  }

  /** Mic capture failed in the renderer (today it died silently in console.error). */
  onMicError(message: string): void {
    if (this.state === 'connecting' || this.state === 'recording') {
      this.fail(this.generation, message);
    }
  }

  private async start(): Promise<void> {
    const gen = ++this.generation;
    this.clearHideTimer();

    const deepgramKey = getDeepgramKey();
    const provider = getAppSettings().correctionProvider;
    const missingProviderConfig =
      (provider === 'anthropic-api' && !getAnthropicKey()) ||
      (provider === 'openai-compatible' && !getAppSettings().openaiBaseUrl.trim());
    if (!deepgramKey || missingProviderConfig) {
      showOverlay();
      this.setState(
        'error',
        !deepgramKey
          ? 'Chưa có Deepgram API key — mở Cài đặt'
          : provider === 'anthropic-api'
            ? 'Chưa có Anthropic API key — mở Cài đặt'
            : 'Chưa cấu hình API tùy chỉnh — mở Cài đặt',
      );
      this.scheduleIdle(gen, ERROR_OVERLAY_MS);
      return;
    }

    showOverlay();
    this.setState('connecting');
    // Audible cue from the MAIN process — independent of the overlay renderer's
    // audio stack, so the user always gets feedback that the hotkey registered.
    shell.beep();
    // Start the mic NOW and buffer frames — words spoken while the Deepgram
    // socket is still connecting must not be lost.
    this.pendingChunks = [];
    this.send(IPC.MicStart);

    const callbacks: SttCallbacks = {
      onInterim: (transcript, isFinal) => {
        if (gen === this.generation) this.send(IPC.SttInterim, { transcript, isFinal });
      },
      onError: (error) => {
        if (gen !== this.generation) return;
        this.stt = null;
        this.send(IPC.MicStop);
        this.fail(gen, `Lỗi nhận dạng giọng nói: ${error.message}`);
      },
    };

    try {
      // Try the warm socket first — it's a synchronous handoff, so the `gen` guard below
      // still protects the cold path's await without needing a second check here.
      const warmSocket = sttWarm.acquire();
      const stt = warmSocket
        ? SttSession.fromSocket(warmSocket, callbacks)
        : await SttSession.start(deepgramKey, callbacks);
      if (gen !== this.generation) {
        stt.abort();
        return;
      }
      this.stt = stt;
      this.sttStartedAt = Date.now();
      // Flush audio captured while the socket was connecting.
      for (const chunk of this.pendingChunks) stt.sendChunk(chunk);
      this.pendingChunks = [];
      this.setState('recording');
      this.recordingLimitTimer = setTimeout(() => {
        if (gen !== this.generation || this.state !== 'recording') return;
        this.stt?.abort();
        this.stt = null;
        this.send(IPC.MicStop);
        this.setState('error', 'Ghi âm quá 90 giây — đã tự dừng để bảo vệ mic');
        this.scheduleIdle(gen, ERROR_OVERLAY_MS);
        sttWarm.warmUp(); // end-of-session (recording cap) — re-warm for the next dictation
      }, RECORDING_MAX_MS);
    } catch (err) {
      if (gen !== this.generation) return;
      this.fail(gen, `Không kết nối được Deepgram: ${(err as Error).message}`);
    }
  }

  private async stopAndProcess(): Promise<void> {
    const gen = this.generation;
    const stt = this.stt;
    if (!stt) {
      // Still connecting — treat as cancel.
      this.cancel();
      return;
    }
    this.stt = null;
    this.clearRecordingLimit();

    const totalStart = Date.now();
    this.setState('finalizing');
    this.send(IPC.MicStop);

    let transcript = '';
    try {
      transcript = await stt.finish();
    } catch (err) {
      this.fail(gen, `Lỗi khi chốt câu: ${(err as Error).message}`);
      return;
    }
    if (gen !== this.generation) return;

    const sttMs = Date.now() - this.sttStartedAt;

    if (!transcript) {
      this.fail(gen, 'Không nghe được gì — thử lại nhé');
      return;
    }

    const settings = getAppSettings();

    this.setState('correcting', 'Đang sửa câu… (Esc để hủy)');
    const claudeStart = Date.now();
    let correction: CorrectionResult;
    try {
      if (settings.correctionProvider === 'claude-code') {
        correction = await correctTranscriptViaClaudeCode(transcript, settings.claudeCodeModel);
      } else if (settings.correctionProvider === 'openai-compatible') {
        correction = await correctTranscriptViaOpenAI(
          settings.openaiBaseUrl,
          getOpenaiKey() ?? '',
          settings.openaiModel,
          transcript,
        );
      } else {
        const anthropicKey = getAnthropicKey();
        if (!anthropicKey) {
          this.fail(gen, 'Chưa có Anthropic API key');
          return;
        }
        correction = await correctTranscript(anthropicKey, transcript);
      }
    } catch (err) {
      this.fail(gen, `Lỗi sửa câu: ${(err as Error).message}`);
      return;
    }
    if (gen !== this.generation) return;
    const claudeMs = Date.now() - claudeStart;

    // Kick TTS synthesis off NOW so it overlaps insertion — it only needs the
    // corrected text. Awaited after the toast/log; failures are best-effort.
    let ttsPromise: Promise<Buffer> | null = null;
    if (settings.ttsEnabled && correction.corrected_english) {
      const dgKey = getDeepgramKey();
      if (dgKey) {
        ttsPromise = synthesize(dgKey, correction.corrected_english, settings.ttsVoice);
        // Observe now so an early bail (cancel/error) can't cause an unhandledRejection.
        // NOTE: .catch() here returns a NEW promise that we discard — the original
        // ttsPromise is untouched and still rejects when awaited below.
        ttsPromise.catch(() => {});
      }
    }

    const toInsert =
      settings.insertMode === 'corrected-english'
        ? correction.corrected_english
        : correction.vietnamese_translation;

    this.setState('inserting');
    const pasted = await insertText(toInsert, settings.insertionStrategy);
    if (gen !== this.generation) return;

    this.send(IPC.ResultToast, {
      correctedEnglish: correction.corrected_english,
      errors: correction.errors,
      inserted: settings.insertMode,
      insertFailed: !pasted,
      durationMs: settings.toastDurationMs,
    });

    appendLogEntry({
      ts: new Date().toISOString(),
      raw_transcript: transcript,
      corrected_english: correction.corrected_english,
      errors: correction.errors,
      vietnamese_translation: correction.vietnamese_translation,
      insert_mode: settings.insertMode,
      latency_ms: { stt: sttMs, claude: claudeMs, total: Date.now() - totalStart },
    });

    // TTS is best-effort: failures must not block the loop.
    if (ttsPromise && gen === this.generation) {
      this.setState('speaking');
      try {
        const wav = await ttsPromise;
        if (gen === this.generation) {
          this.send(IPC.TtsPlay, wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength));
          // Stay in 'speaking' — Esc must stay registered while audio actually plays —
          // until the renderer reports playback finished (onTtsEnded), cancel() supersedes
          // this generation (cancel's TtsStop round-trips back as a TtsEnded too, see
          // App.tsx), or we time out. The 45s speaking watchdog is the outer belt for this.
          await this.waitForTtsPlayback();
        }
      } catch (err) {
        slog.warn('[tts] synthesis failed:', err); // keep existing scope/logger naming
      }
    }
    if (gen !== this.generation) return;

    this.setState('idle');
    this.scheduleHide(gen, settings.toastDurationMs + 500);
    sttWarm.warmUp(); // end-of-session (success) — re-warm for the next dictation
  }

  private fail(gen: number, message: string): void {
    if (gen !== this.generation) return;
    this.generation++; // a second fail() with the old gen becomes a no-op
    this.send(IPC.MicStop); // no-op if the mic isn't running
    this.setState('error', message);
    this.scheduleIdle(this.generation, ERROR_OVERLAY_MS);
    sttWarm.warmUp(); // end-of-session (failure) — re-warm for the next dictation
  }

  private scheduleIdle(gen: number, ms: number): void {
    this.clearHideTimer();
    this.hideTimer = setTimeout(() => {
      if (gen !== this.generation) return;
      this.setState('idle');
      hideOverlay();
    }, ms);
  }

  private scheduleHide(gen: number, ms: number): void {
    this.clearHideTimer();
    this.hideAt = Date.now() + ms;
    this.hideTimer = setTimeout(() => {
      if (gen !== this.generation) return;
      hideOverlay();
    }, ms);
  }

  /**
   * Awaits playback-finished for the speaking block: resolves on the renderer's TtsEnded
   * (see onTtsEnded — natural end, playback error, or a TtsStop-triggered stop) or a 30s
   * safety timeout if the renderer never answers.
   */
  private waitForTtsPlayback(): Promise<void> {
    // Settle any prior wait first (possible if its TtsEnded was dropped, e.g. overlay
    // reloading): otherwise the ORPHANED 30s timer would stay armed and later resolve
    // THIS wait early — idle while audio still plays, Esc unregistered. Resolving the
    // stale wait is harmless: its stopAndProcess is stale-gen and returns immediately.
    this.resolveTtsPlayback();
    return new Promise<void>((resolve) => {
      this.ttsEndedResolve = resolve;
      this.ttsEndedTimer = setTimeout(() => this.resolveTtsPlayback(), TTS_PLAYBACK_TIMEOUT_MS);
    });
  }

  /** Resolves the in-flight waitForTtsPlayback(), if any. Safe to call with none pending. */
  private resolveTtsPlayback(): void {
    if (this.ttsEndedTimer) {
      clearTimeout(this.ttsEndedTimer);
      this.ttsEndedTimer = null;
    }
    const resolve = this.ttsEndedResolve;
    this.ttsEndedResolve = null;
    resolve?.();
  }

  private clearHideTimer(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private clearRecordingLimit(): void {
    if (this.recordingLimitTimer) {
      clearTimeout(this.recordingLimitTimer);
      this.recordingLimitTimer = null;
    }
  }

  private setState(state: SessionStateName, message?: string): void {
    slog.info(`state -> ${state}${message ? ` (${message})` : ''}`);
    this.state = state;
    this.stateSince = Date.now();
    // Esc is a global shortcut only while a session is in flight.
    setEscapeActive(state !== 'idle' && state !== 'error');
    this.send(IPC.SessionState, { state, message });
  }

  private send(channel: string, payload?: unknown): void {
    const win = getOverlayWindow();
    if (win.webContents.isLoading()) {
      slog.warn(`overlay still loading, message may drop: ${channel}`);
    }
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

export const voiceSession = new VoiceSession();
