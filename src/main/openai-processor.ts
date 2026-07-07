import { CORRECTION_JSON_SYSTEM_PROMPT } from '../shared/schema';
import type { CorrectionResult } from '../shared/types';
import { extractJsonObject } from './claude-code-processor';
import { isCorrectionResult } from './claude-processor';

const REQUEST_TIMEOUT_MS = 60_000;

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string };
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

/**
 * Correct + translate via any OpenAI-compatible /chat/completions endpoint
 * (Groq, OpenRouter, DeepSeek, local Ollama, ...). No structured-output
 * guarantee across vendors, so JSON is requested by prompt and parsed
 * defensively — malformed data throws and never reaches the insertion path.
 */
export async function correctTranscriptViaOpenAI(
  baseUrl: string,
  apiKey: string,
  model: string,
  transcript: string,
): Promise<CorrectionResult> {
  if (!baseUrl.trim()) throw new Error('Chưa cấu hình Base URL của API.');
  if (!model.trim()) throw new Error('Chưa cấu hình tên model.');

  let response: Response;
  try {
    response = await fetch(`${normalizeBaseUrl(baseUrl)}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: model.trim(),
        messages: [
          { role: 'system', content: CORRECTION_JSON_SYSTEM_PROMPT },
          { role: 'user', content: `Raw STT transcript:\n"""${transcript}"""` },
        ],
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') {
      throw new Error('API không phản hồi (quá 60 giây).');
    }
    throw new Error(`Không gọi được API: ${(err as Error).message}`);
  }

  const data = (await response.json().catch(() => null)) as ChatCompletionResponse | null;
  if (!response.ok) {
    const detail = data?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`API từ chối: ${detail}`);
  }

  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('API không trả về nội dung.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(text));
  } catch {
    throw new Error('Kết quả từ API sai định dạng JSON.');
  }
  if (!isCorrectionResult(parsed)) {
    throw new Error('Kết quả từ API thiếu trường bắt buộc.');
  }
  return parsed;
}

/** Availability probe for the settings "validate" button: GET {base}/models. */
export async function checkOpenAiEndpoint(baseUrl: string, apiKey: string): Promise<boolean> {
  if (!baseUrl.trim()) return false;
  try {
    const res = await fetch(`${normalizeBaseUrl(baseUrl)}/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
