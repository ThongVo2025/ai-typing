import { DeepgramClient } from '@deepgram/sdk';
import log from './logger';
import { getDeepgramKey } from './settings';
import { sttConnectArgs, type V1Socket } from './stt-deepgram';

const wlog = log.scope('stt-warm');

/**
 * Keep exactly ONE warm Deepgram socket alive between dictation sessions so the
 * hotkey -> recording transition is instant instead of paying a fresh TLS + WS
 * handshake (~0.5-1s) every time. Never a pool — one socket, or none.
 *
 * Guardrail (non-negotiable): when anything goes wrong here, the feature must degrade to
 * EXACTLY today's cold-dial behavior. There is no retry/backoff loop anywhere in this
 * module — a failed warmUp() simply leaves state 'cold', and the next acquire() call
 * returns null so the caller falls back to SttSession.start() (the pre-existing cold path)
 * exactly as if this module didn't exist.
 */

/** How often a KeepAlive text frame is sent to hold the socket open past Deepgram's
 *  ~10s silent-stream timeout (NET-0001). KeepAlive frames are not billed. */
const KEEPALIVE_MS = 5_000;
/** Upper bound on how long a warm socket is trusted before it's recycled — bounds a
 *  forgotten idle connection instead of letting it live forever. Re-warmed on next use. */
const MAX_WARM_AGE_MS = 5 * 60_000;
// (Dial timeout is NOT duplicated here — it comes from sttConnectArgs' own
// connectionTimeoutInSeconds, which the SDK turns into the underlying socket's own
// connect timeout; see waitForOpen() below.)

type WarmState = 'cold' | 'dialing' | 'warm';

let state: WarmState = 'cold';
let socket: V1Socket | null = null;
let keepAliveTimer: NodeJS.Timeout | null = null;
let maxAgeTimer: NodeJS.Timeout | null = null;
/**
 * Bumped by invalidate() and by every warmUp() dial. An in-flight dial captures the value
 * at the moment it started; when it settles (open or error) it compares against the
 * current value. A mismatch means a newer warmUp()/invalidate() ran while we were dialing,
 * so our result is stale — discard it (closing the socket if we got one) instead of
 * resurrecting a connection behind the current state's back.
 */
let generation = 0;

function clearTimers(): void {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  if (maxAgeTimer) {
    clearTimeout(maxAgeTimer);
    maxAgeTimer = null;
  }
}

/** Transition to 'cold'. Idempotent — a second call while already cold is a silent no-op,
 *  which matters because a deliberate close (invalidate/maxAge) and the socket's own
 *  'close' event can both reach here for the same teardown (see becomeWarm's handlers). */
function goCold(reason: string): void {
  if (state === 'cold') return;
  clearTimers();
  socket = null;
  state = 'cold';
  wlog.info(`-> cold (${reason})`);
}

function sendKeepAlive(): void {
  if (state !== 'warm' || !socket) return;
  try {
    socket.sendKeepAlive({ type: 'KeepAlive' });
  } catch (err) {
    wlog.info('keepalive send failed — treating socket as closed', err);
    goCold('keepalive send failed');
  }
}

function becomeWarm(s: V1Socket): void {
  socket = s;
  state = 'warm';
  wlog.info(`-> warm (keepalive every ${KEEPALIVE_MS}ms, recycled after ${MAX_WARM_AGE_MS}ms)`);

  // We still own this socket: register handlers directly. If acquire() hands it off,
  // SttSession.fromSocket()'s socket.on(...) calls REPLACE these (assignment semantics in
  // the SDK — see stt-deepgram.ts's fromSocket doc comment), so there is nothing to
  // unregister on the handoff path. The `state !== 'warm'` guard below covers the other
  // handoff: a deliberate close (invalidate/maxAge) flips state to 'cold' BEFORE calling
  // socket.close(), and the SDK's close() calls the close handler synchronously — so by
  // the time this handler runs for our own deliberate close, it sees 'cold' and no-ops
  // instead of logging a misleading "closed while idle".
  s.on('error', (err) => {
    if (state !== 'warm') return;
    wlog.info('warm socket errored while idle', err);
    goCold('socket error while warm');
  });
  s.on('close', () => {
    if (state !== 'warm') return;
    wlog.info('warm socket closed while idle');
    goCold('socket close while warm');
  });

  keepAliveTimer = setInterval(sendKeepAlive, KEEPALIVE_MS);
  keepAliveTimer.unref();
  maxAgeTimer = setTimeout(() => {
    const dying = socket;
    goCold('max age reached'); // flip to cold first so the close handler above no-ops
    try {
      dying?.close();
    } catch {
      /* already gone */
    }
  }, MAX_WARM_AGE_MS);
  maxAgeTimer.unref();
}

async function dial(apiKey: string, myGen: number): Promise<void> {
  try {
    const client = new DeepgramClient({ apiKey });
    const s = await client.listen.v1.connect(sttConnectArgs(apiKey));
    s.connect();
    await s.waitForOpen();
    if (myGen !== generation) {
      // Superseded by invalidate()/a newer warmUp() while dialing — orphaned, drop it.
      try {
        s.close();
      } catch {
        /* already gone */
      }
      return;
    }
    becomeWarm(s);
  } catch (err) {
    if (myGen !== generation) return; // superseded — state belongs to whoever came after us
    wlog.warn('warm-up dial failed — staying cold, next session dials cold exactly like today', err);
    state = 'cold';
  }
}

/**
 * Dial a socket ahead of the next dictation. No-op unless currently 'cold' (idempotent —
 * safe to call from multiple end-of-session sites). No retry loop: a failed dial just
 * leaves 'cold', and the next acquire() misses, falling back to today's cold dial.
 */
export function warmUp(): void {
  if (state !== 'cold') return;
  const apiKey = getDeepgramKey();
  if (!apiKey) return; // no key configured yet — stay cold silently, nothing to warm
  state = 'dialing';
  const myGen = ++generation;
  wlog.info('dialing warm socket');
  void dial(apiKey, myGen);
}

/**
 * Hand the warm socket to a new session, if one is ready. Only ever one socket to give —
 * a hit transfers ownership (state -> 'cold') rather than leaving a pool behind.
 */
export function acquire(): V1Socket | null {
  if (state !== 'warm' || !socket) return null;
  const s = socket;
  clearTimers();
  socket = null;
  state = 'cold';
  wlog.info('acquired by a new session — ownership transferred');
  return s;
}

/** Close whatever is live/in-flight and go cold. Call on Deepgram key rotation and app quit. */
export function invalidate(): void {
  generation++; // orphan any in-flight dial so it can't resurrect after this
  const s = socket;
  if (state !== 'cold') goCold('invalidated');
  if (s) {
    try {
      s.close();
    } catch {
      /* already closing */
    }
  }
}
