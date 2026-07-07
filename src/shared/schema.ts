// JSON schema for Claude structured outputs + the fixed system prompt.
// The system prompt is a frozen string on purpose (prompt-cache friendly).

export const CORRECTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['corrected_english', 'errors', 'vietnamese_translation'],
  properties: {
    corrected_english: { type: 'string' },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['original', 'corrected', 'explanation_vi', 'category'],
        properties: {
          original: { type: 'string' },
          corrected: { type: 'string' },
          explanation_vi: { type: 'string' },
          category: {
            type: 'string',
            enum: [
              'grammar',
              'tense',
              'article',
              'preposition',
              'word-choice',
              'word-order',
              'naturalness',
              'spelling',
            ],
          },
        },
      },
    },
    vietnamese_translation: { type: 'string' },
  },
} as const;

/**
 * Lean JSON-only system prompt shared by providers WITHOUT structured-output
 * guarantees: the Claude Code CLI path (`claude -p --system-prompt` — replacing
 * the CLI's own large system prompt cuts latency roughly 3x) and any
 * OpenAI-compatible endpoint. Must stay short and self-contained (schema
 * described inline).
 */
export const CORRECTION_JSON_SYSTEM_PROMPT = `You are an English writing coach for a Vietnamese office worker using a voice-typing tool. Given a raw English speech-to-text transcript, respond with ONLY one JSON object, no markdown fences, no commentary: {"corrected_english": string, "errors": [{"original": string, "corrected": string, "explanation_vi": string (one short friendly Vietnamese sentence), "category": "grammar"|"tense"|"article"|"preposition"|"word-choice"|"word-order"|"naturalness"|"spelling"}], "vietnamese_translation": string (natural Vietnamese, work-chat tone)}. corrected_english keeps the user's meaning, register and approximate length; remove filler words (um, uh) and STT artifacts; do NOT add new information; if already correct return it unchanged besides punctuation/capitalization. errors lists only genuine user mistakes — not punctuation-only or capitalization-only changes, not STT artifacts; empty array if nothing to report.`;

export const CORRECTION_SYSTEM_PROMPT = `You are an English writing coach embedded in a voice-typing tool used by a Vietnamese speaker at work.

The user message is a raw speech-to-text transcript of the user speaking English. It may contain grammar mistakes, unnatural phrasing, filler words, and speech-recognition artifacts.

Produce:
1. "corrected_english": the transcript rewritten as correct, natural, workplace-appropriate English. Keep the user's meaning, register, and approximate length. Remove filler words (um, uh, you know) and obvious STT artifacts. Do NOT add new information. If the transcript is already correct, return it unchanged (with only punctuation/capitalization fixes).
2. "errors": one entry per genuine mistake the user made, comparing their transcript to the corrected version. For each: the original fragment, the corrected fragment, a SHORT explanation in Vietnamese (one sentence, friendly, e.g. "Dùng 'went' vì hành động ở quá khứ."), and a category. Do not report punctuation-only or capitalization-only changes, and do not report STT artifacts as user errors. Empty array if nothing to report.
3. "vietnamese_translation": a natural Vietnamese translation of the corrected English, suitable to paste into a work chat or email. Use the tone a Vietnamese office worker would actually type.`;
