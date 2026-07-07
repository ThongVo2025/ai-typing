import Anthropic from '@anthropic-ai/sdk';
import type { KeyValueValidationRequest, KeyValueValidationResult, KeyValidationResult } from '../shared/types';
import { checkClaudeCodeAvailable } from './claude-code-processor';
import { checkOpenAiEndpoint } from './openai-processor';
import { getAnthropicKey, getAppSettings, getDeepgramKey, getOpenaiKey } from './settings';

export async function validateKeys(): Promise<KeyValidationResult> {
  const result: KeyValidationResult = {
    deepgram: false,
    anthropic: false,
    claudeCode: false,
    openai: false,
    errors: [],
  };
  const settings = getAppSettings();
  const provider = settings.correctionProvider;

  result.claudeCode = await checkClaudeCodeAvailable();
  if (!result.claudeCode && provider === 'claude-code') {
    result.errors.push('Claude Code: không tìm thấy lệnh `claude` trên máy.');
  }

  if (settings.openaiBaseUrl.trim()) {
    result.openai = await checkOpenAiEndpoint(settings.openaiBaseUrl, getOpenaiKey() ?? '');
    if (!result.openai && provider === 'openai-compatible') {
      result.errors.push('API tùy chỉnh: không gọi được endpoint /models (kiểm tra Base URL và key).');
    }
  } else if (provider === 'openai-compatible') {
    result.errors.push('API tùy chỉnh: chưa nhập Base URL.');
  }

  const deepgramKey = getDeepgramKey();
  if (!deepgramKey) {
    result.errors.push('Deepgram: chưa có key nào được lưu.');
  } else {
    try {
      const res = await fetch('https://api.deepgram.com/v1/projects', {
        headers: { Authorization: `Token ${deepgramKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        result.deepgram = true;
      } else {
        result.errors.push(`Deepgram: key bị từ chối (HTTP ${res.status}).`);
      }
    } catch (err) {
      result.errors.push(`Deepgram: không gọi được API — ${(err as Error).message}`);
    }
  }

  const anthropicKey = getAnthropicKey();
  if (!anthropicKey) {
    if (provider === 'anthropic-api') {
      result.errors.push('Anthropic: chưa có key nào được lưu.');
    }
  } else {
    try {
      const client = new Anthropic({ apiKey: anthropicKey, timeout: 15_000 });
      await client.models.retrieve('claude-opus-4-8');
      result.anthropic = true;
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        result.errors.push('Anthropic: key không hợp lệ.');
      } else {
        result.errors.push(`Anthropic: lỗi khi kiểm tra — ${(err as Error).message}`);
      }
    }
  }

  return result;
}

/**
 * Validate-as-typed for KeyField: checks the VALUE the user just typed, not
 * anything persisted. The value flows renderer -> main only for this one
 * request/response round trip — never written to the store, never echoed
 * back to the renderer.
 */
export async function validateKeyValue(
  req: KeyValueValidationRequest,
): Promise<KeyValueValidationResult> {
  const value = req.value.trim();
  if (!value) return { ok: false, reason: 'Chưa nhập key.' };

  if (req.kind === 'deepgram') {
    try {
      const res = await fetch('https://api.deepgram.com/v1/projects', {
        headers: { Authorization: `Token ${value}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true };
      return { ok: false, reason: `Key bị từ chối (HTTP ${res.status}).` };
    } catch (err) {
      return { ok: false, reason: `Không gọi được API — ${(err as Error).message}` };
    }
  }

  // anthropic — same probe as validateKeys(), but against the typed value.
  try {
    const client = new Anthropic({ apiKey: value, timeout: 15_000 });
    await client.models.retrieve('claude-opus-4-8');
    return { ok: true };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return { ok: false, reason: 'Key không hợp lệ.' };
    }
    return { ok: false, reason: `Lỗi khi kiểm tra — ${(err as Error).message}` };
  }
}
