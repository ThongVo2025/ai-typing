import { DeepgramClient } from '@deepgram/sdk';

export interface SttCallbacks {
  /** Fired on every transcript update. isFinal=true means this segment is locked in. */
  onInterim: (transcript: string, isFinal: boolean) => void;
  /** Fired when the socket dies unexpectedly mid-session. */
  onError: (error: Error) => void;
}

type V1Socket = Awaited<ReturnType<DeepgramClient['listen']['v1']['connect']>>;

const FINALIZE_TIMEOUT_MS = 2000;
const CONNECT_TIMEOUT_MS = 8000;

/**
 * Belt-and-braces on top of the SDK's own `connectionTimeoutInSeconds`: if the
 * socket never opens, close it best-effort and reject instead of hanging the
 * 'connecting' state forever. The timer is always cleared so a successful open
 * doesn't leave a stray 8s timeout running for the rest of the session.
 */
async function waitForOpenOrTimeout(socket: V1Socket): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Deepgram không phản hồi sau 8 giây'));
    }, CONNECT_TIMEOUT_MS);
  });
  try {
    await Promise.race([socket.waitForOpen(), timeout]);
  } catch (err) {
    try {
      socket.close();
    } catch {
      /* best-effort */
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One live-STT session over Deepgram's nova-3 WebSocket. Audio format is fixed
 * by contract with the renderer worklet: linear16, 16 kHz, mono.
 *
 * NOTE: unlike REST calls, the live WS does not use the client's auth provider —
 * the Authorization header must be passed explicitly in the connect args.
 */
export class SttSession {
  private finals: string[] = [];
  private closed = false;
  private finalizeResolve: (() => void) | null = null;

  private constructor(
    private readonly socket: V1Socket,
    private readonly callbacks: SttCallbacks,
  ) {}

  static async start(apiKey: string, callbacks: SttCallbacks): Promise<SttSession> {
    const client = new DeepgramClient({ apiKey });
    const socket = await client.listen.v1.connect({
      model: 'nova-3',
      language: 'en',
      encoding: 'linear16',
      sample_rate: 16000,
      channels: 1,
      interim_results: 'true',
      punctuate: 'true',
      smart_format: 'true',
      Authorization: `Token ${apiKey}`,
      reconnectAttempts: 0,
      connectionTimeoutInSeconds: 8,
    });

    const session = new SttSession(socket, callbacks);

    socket.on('message', (message) => session.handleMessage(message));
    socket.on('error', (error) => {
      if (!session.closed) callbacks.onError(error);
    });
    socket.on('close', () => {
      // Normal on CloseStream; only an error if we didn't ask for it.
      if (!session.closed && session.finalizeResolve === null) {
        callbacks.onError(new Error('Kết nối Deepgram bị đóng giữa chừng.'));
      }
    });

    socket.connect();
    await waitForOpenOrTimeout(socket);
    return session;
  }

  private handleMessage(message: { type?: string }): void {
    if (message.type !== 'Results') return;
    const results = message as unknown as {
      is_final?: boolean;
      from_finalize?: boolean;
      channel: { alternatives: Array<{ transcript: string }> };
    };
    const transcript = results.channel?.alternatives?.[0]?.transcript ?? '';
    if (transcript.trim().length > 0) {
      if (results.is_final) {
        this.finals.push(transcript.trim());
        this.callbacks.onInterim(transcript.trim(), true);
      } else {
        this.callbacks.onInterim(transcript, false);
      }
    }
    // Finalize acknowledged — everything buffered has been flushed.
    if (results.from_finalize && this.finalizeResolve) {
      this.finalizeResolve();
      this.finalizeResolve = null;
    }
  }

  sendChunk(chunk: ArrayBuffer): void {
    if (this.closed) return;
    try {
      this.socket.sendMedia(chunk);
    } catch {
      // Socket already closing — drop the chunk.
    }
  }

  /** Flush remaining audio, wait for trailing finals (bounded), and return the full transcript. */
  async finish(): Promise<string> {
    if (this.closed) return this.transcript();
    await new Promise<void>((resolve) => {
      this.finalizeResolve = resolve;
      const timer = setTimeout(() => {
        if (this.finalizeResolve) {
          this.finalizeResolve = null;
          resolve();
        }
      }, FINALIZE_TIMEOUT_MS);
      // Wrap resolve so the timer is cleared on the ack path too.
      const original = this.finalizeResolve;
      this.finalizeResolve = () => {
        clearTimeout(timer);
        original();
      };
      try {
        this.socket.sendFinalize({ type: 'Finalize' });
      } catch {
        this.finalizeResolve = null;
        clearTimeout(timer);
        resolve();
      }
    });
    this.teardown(true);
    return this.transcript();
  }

  /** Cancel without a result (Esc). */
  abort(): void {
    this.teardown(false);
  }

  private teardown(graceful: boolean): void {
    if (this.closed) return;
    this.closed = true;
    try {
      if (graceful) this.socket.sendCloseStream({ type: 'CloseStream' });
    } catch {
      /* already closed */
    }
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }

  private transcript(): string {
    return this.finals.join(' ').trim();
  }
}
