import Anthropic from '@anthropic-ai/sdk';
import { CORRECTION_SCHEMA, CORRECTION_SYSTEM_PROMPT } from '../shared/schema';
import type { CorrectionResult, GrammarError } from '../shared/types';

let cachedClient: Anthropic | null = null;
let cachedKey: string | null = null;

function getClient(apiKey: string): Anthropic {
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function isCorrectionResult(value: unknown): value is CorrectionResult {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.corrected_english === 'string' &&
    typeof v.vietnamese_translation === 'string' &&
    Array.isArray(v.errors) &&
    (v.errors as unknown[]).every(
      (e) =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as GrammarError).original === 'string' &&
        typeof (e as GrammarError).corrected === 'string' &&
        typeof (e as GrammarError).explanation_vi === 'string',
    )
  );
}

/**
 * Correct + translate a raw English STT transcript via Claude structured outputs.
 * Never returns malformed data — throws instead, so raw JSON can't reach the
 * insertion path.
 */
export async function correctTranscript(
  apiKey: string,
  transcript: string,
): Promise<CorrectionResult> {
  const client = getClient(apiKey);

  const response = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 2048,
    system: CORRECTION_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: transcript }],
    output_config: {
      format: {
        type: 'json_schema',
        schema: CORRECTION_SCHEMA as unknown as Record<string, unknown>,
      },
    },
  });

  if (response.stop_reason === 'max_tokens') {
    throw new Error('Câu quá dài — kết quả bị cắt. Hãy nói câu ngắn hơn.');
  }

  const text = response.content.find((block) => block.type === 'text')?.text;
  if (!text) {
    throw new Error('Claude không trả về nội dung.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Không phân tích được kết quả từ Claude.');
  }
  if (!isCorrectionResult(parsed)) {
    throw new Error('Kết quả từ Claude sai định dạng.');
  }
  return parsed;
}
