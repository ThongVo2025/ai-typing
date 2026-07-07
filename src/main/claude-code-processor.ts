import { spawn, type ChildProcess } from 'node:child_process';
import { CORRECTION_JSON_SYSTEM_PROMPT } from '../shared/schema';
import type { CorrectionResult } from '../shared/types';
import { isCorrectionResult } from './claude-processor';

const CLAUDE_TIMEOUT_MS = 90_000;

/** Envelope printed by `claude -p --output-format json`. */
interface ClaudeCliEnvelope {
  is_error?: boolean;
  subtype?: string;
  result?: string;
}

/**
 * `child.kill()` on Windows only kills the direct process — the `claude` CLI
 * launcher spawns node children that survive it. Kill the whole tree instead.
 */
function killTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    child.kill('SIGKILL');
  }
}

/**
 * Run the locally-installed Claude Code CLI in headless print mode. The prompt
 * goes through stdin (no shell, no quoting pitfalls); `claude` must be an .exe
 * on PATH (the standard Claude Code install).
 */
function runClaude(args: string[], stdinText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      killTree(child);
      reject(new Error('Claude Code không phản hồi (quá 90 giây).'));
    }, CLAUDE_TIMEOUT_MS);

    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(new Error('Không tìm thấy lệnh `claude` — hãy cài Claude Code hoặc chuyển sang Anthropic API trong Cài đặt.'));
      } else {
        reject(err);
      }
    });
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`claude thoát với mã ${code}: ${stderr.slice(0, 300)}`));
    });

    child.stdin.write(stdinText, 'utf8');
    child.stdin.end();
  });
}

/** Pull the first {...last} JSON object out of a response that may carry fences/prose. */
export function extractJsonObject(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Claude Code không trả về JSON.');
  }
  return text.slice(start, end + 1);
}

export async function correctTranscriptViaClaudeCode(
  transcript: string,
  model: string,
): Promise<CorrectionResult> {
  const args = [
    '-p',
    '--output-format',
    'json',
    '--max-turns',
    '1',
    '--strict-mcp-config', // skip the user's MCP servers: faster, no side effects
    '--system-prompt',
    CORRECTION_JSON_SYSTEM_PROMPT,
  ];
  if (model && model !== 'default') {
    args.push('--model', model);
  }

  const prompt = `Raw STT transcript:\n"""${transcript}"""`;
  const raw = await runClaude(args, prompt);

  let envelope: ClaudeCliEnvelope;
  try {
    envelope = JSON.parse(raw) as ClaudeCliEnvelope;
  } catch {
    throw new Error('Không đọc được phản hồi từ Claude Code.');
  }
  if (envelope.is_error || typeof envelope.result !== 'string') {
    throw new Error(`Claude Code báo lỗi (${envelope.subtype ?? 'unknown'}).`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(envelope.result));
  } catch {
    throw new Error('Kết quả từ Claude Code sai định dạng JSON.');
  }
  if (!isCorrectionResult(parsed)) {
    throw new Error('Kết quả từ Claude Code thiếu trường bắt buộc.');
  }
  return parsed;
}

/** Cheap availability probe for the settings "validate" button. */
export function checkClaudeCodeAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--version'], { windowsHide: true });
    const timer = setTimeout(() => {
      killTree(child);
      resolve(false);
    }, 15_000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}
