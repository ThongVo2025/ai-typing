import { globalShortcut } from 'electron';
import { uIOhook, UiohookKey, type UiohookKeyboardEvent } from 'uiohook-napi';

// Dual hotkey mechanism:
//  1. Electron globalShortcut (RegisterHotKey) — consumes the keystroke, but
//     Vietnamese IME tools (Unikey/EVKey) hook the keyboard while the user is
//     typing in a text field and can eat the combo before RegisterHotKey sees
//     it — exactly the "works only when no input is focused" symptom.
//  2. uiohook-napi low-level keyboard hook — sees physical keys regardless of
//     focus/IME, but cannot consume them.
// Both paths call the same callback; VoiceSession's 350ms debounce dedupes the
// cases where both fire.

export interface HotkeyCallbacks {
  onToggle: () => void;
  onCancel: () => void;
}

interface ParsedAccelerator {
  keycode: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

const KEY_MAP: Record<string, number> = {
  SPACE: UiohookKey.Space,
  ESCAPE: UiohookKey.Escape,
  ESC: UiohookKey.Escape,
  TAB: UiohookKey.Tab,
  ENTER: UiohookKey.Enter,
  RETURN: UiohookKey.Enter,
  BACKSPACE: UiohookKey.Backspace,
  HOME: UiohookKey.Home,
  END: UiohookKey.End,
  INSERT: UiohookKey.Insert,
  DELETE: UiohookKey.Delete,
  COMMA: UiohookKey.Comma,
  PERIOD: UiohookKey.Period,
  SLASH: UiohookKey.Slash,
  SEMICOLON: UiohookKey.Semicolon,
  QUOTE: UiohookKey.Quote,
  MINUS: UiohookKey.Minus,
  EQUAL: UiohookKey.Equal,
  BACKQUOTE: UiohookKey.Backquote,
};
for (let i = 0; i < 26; i++) {
  const letter = String.fromCharCode(65 + i);
  KEY_MAP[letter] = (UiohookKey as unknown as Record<string, number>)[letter];
}
for (let d = 0; d <= 9; d++) {
  KEY_MAP[String(d)] = (UiohookKey as unknown as Record<string, number>)[String(d)];
}
for (let f = 1; f <= 12; f++) {
  KEY_MAP[`F${f}`] = (UiohookKey as unknown as Record<string, number>)[`F${f}`];
}

function parseAccelerator(accelerator: string): ParsedAccelerator | null {
  const parsed: ParsedAccelerator = {
    keycode: -1,
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
  };
  for (const rawPart of accelerator.split('+')) {
    const part = rawPart.trim().toUpperCase();
    if (part === 'CONTROL' || part === 'CTRL' || part === 'CMDORCTRL' || part === 'COMMANDORCONTROL') {
      parsed.ctrl = true;
    } else if (part === 'ALT' || part === 'ALTGR' || part === 'OPTION') {
      parsed.alt = true;
    } else if (part === 'SHIFT') {
      parsed.shift = true;
    } else if (part === 'SUPER' || part === 'META' || part === 'WIN' || part === 'CMD' || part === 'COMMAND') {
      parsed.meta = true;
    } else if (KEY_MAP[part] !== undefined) {
      parsed.keycode = KEY_MAP[part];
    } else {
      return null; // unmapped key — hook path unavailable for this accelerator
    }
  }
  return parsed.keycode === -1 ? null : parsed;
}

// --- Double-tap Ctrl trigger ---------------------------------------------------
// Vietnamese IMEs mangle Ctrl+Alt chords unpredictably (they eat the modifier
// downs, or the trigger key, or inject fake releases — varies per press), so a
// chord can never be 100% reliable while typing. A double tap of BARE Ctrl is
// something IMEs always pass through (Ctrl+C/V would break otherwise) and only
// the low-level hook can detect it. Always active, alongside the accelerator.
const TAP_MAX_DOWN_MS = 350; // a "tap" = ctrl held at most this long
const TAP_WINDOW_MS = 500; // two taps at most this far apart

let ctrlDownAt = 0;
let ctrlTapDirty = false; // another key was involved — not a clean tap
let lastCleanTapAt = 0;

function isCtrlKeycode(keycode: number): boolean {
  return keycode === UiohookKey.Ctrl || keycode === UiohookKey.CtrlRight;
}

let callbacks: HotkeyCallbacks | null = null;
let currentAccelerator: string | null = null;
let parsedHotkey: ParsedAccelerator | null = null;
let escapeActive = false;
let hookRunning = false;
/** Suppress key-repeat while the combo is held — fire once per physical press. */
let comboHeld = false;
let escapeHeld = false;

// --- Physical modifier state ------------------------------------------------
// Vietnamese IME tools (EVKey/Unikey) keep their LL hook ahead of ours and can
// CONSUME the Ctrl/Alt keydown events — uiohook then sees the trigger key with
// no modifier flags. GetAsyncKeyState reads the physical key state straight
// from the input system, so it can't be fooled by consumed events.
const VK = { CTRL: 0x11, ALT: 0x12, SHIFT: 0x10, LWIN: 0x5b, RWIN: 0x5c };

type AsyncKeyStateFn = (vk: number) => number;
let asyncKeyState: AsyncKeyStateFn | null | undefined; // undefined = not loaded yet

function getAsyncKeyState(): AsyncKeyStateFn | null {
  if (asyncKeyState !== undefined) return asyncKeyState;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    asyncKeyState = user32.func('int16 GetAsyncKeyState(int vKey)') as AsyncKeyStateFn;
  } catch (err) {
    console.error('[hotkeys] GetAsyncKeyState unavailable, falling back to event flags:', err);
    asyncKeyState = null;
  }
  return asyncKeyState;
}

interface ModifierState {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

function physicalModifiers(): ModifierState | null {
  const fn = getAsyncKeyState();
  if (!fn) return null;
  const down = (vk: number) => (fn(vk) & 0x8000) !== 0;
  return {
    ctrl: down(VK.CTRL),
    alt: down(VK.ALT),
    shift: down(VK.SHIFT),
    meta: down(VK.LWIN) || down(VK.RWIN),
  };
}

// --- Recent-modifier history --------------------------------------------------
// EVKey/Unikey go further than eating events: they INJECT fake Ctrl/Alt key-ups
// before letting the trigger key through ("modifier lifting"), so at the moment
// the trigger arrives even GetAsyncKeyState reports the modifiers as released.
// The one thing they can't hide is the REAL key-downs we observed moments
// earlier — so a modifier counts as active if it's down now OR was released
// within the last MODIFIER_GRACE_MS.
const MODIFIER_GRACE_MS = 300;

type ModName = keyof ModifierState;

const modTracker: Record<ModName, { held: boolean; lastRelease: number }> = {
  ctrl: { held: false, lastRelease: 0 },
  alt: { held: false, lastRelease: 0 },
  shift: { held: false, lastRelease: 0 },
  meta: { held: false, lastRelease: 0 },
};

const MOD_KEYCODES: Record<number, ModName> = {
  [UiohookKey.Ctrl]: 'ctrl',
  [UiohookKey.CtrlRight]: 'ctrl',
  [UiohookKey.Alt]: 'alt',
  [UiohookKey.AltRight]: 'alt',
  [UiohookKey.Shift]: 'shift',
  [UiohookKey.ShiftRight]: 'shift',
  [UiohookKey.Meta]: 'meta',
  [UiohookKey.MetaRight]: 'meta',
};

function trackModifier(keycode: number, down: boolean): void {
  const name = MOD_KEYCODES[keycode];
  if (!name) return;
  const t = modTracker[name];
  if (down) {
    t.held = true;
  } else {
    t.held = false;
    t.lastRelease = Date.now();
  }
}

/** Modifier is (or was, within the grace window) genuinely pressed. */
function modifierActive(name: ModName, physical: ModifierState | null): boolean {
  const t = modTracker[name];
  return (
    t.held ||
    (physical ? physical[name] : false) ||
    Date.now() - t.lastRelease < MODIFIER_GRACE_MS
  );
}

/** Strict now-state for modifiers the accelerator must NOT include. */
function modifierDownNow(name: ModName, physical: ModifierState | null): boolean {
  return modTracker[name].held || (physical ? physical[name] : false);
}

function matchesHotkey(e: UiohookKeyboardEvent): boolean {
  if (!parsedHotkey || e.keycode !== parsedHotkey.keycode) return false;
  const physical = physicalModifiers();
  const check = (name: ModName, required: boolean): boolean =>
    required ? modifierActive(name, physical) : !modifierDownNow(name, physical);
  return (
    check('ctrl', parsedHotkey.ctrl) &&
    check('alt', parsedHotkey.alt) &&
    check('shift', parsedHotkey.shift) &&
    check('meta', parsedHotkey.meta)
  );
}

function onHookKeydown(e: UiohookKeyboardEvent): void {
  trackModifier(e.keycode, true);
  if (isCtrlKeycode(e.keycode)) {
    if (ctrlDownAt === 0) {
      // ignore key-repeat while held
      ctrlDownAt = Date.now();
      ctrlTapDirty = false;
    }
  } else {
    // Any other key breaks the tap sequence (so Ctrl+C, Ctrl+V, ... never fire).
    ctrlTapDirty = true;
    lastCleanTapAt = 0;
  }
  if (matchesHotkey(e)) {
    if (!comboHeld) {
      comboHeld = true;
      console.log(`[hotkey] ${new Date().toISOString().slice(11, 23)} fired via low-level hook`);
      callbacks?.onToggle();
    }
    return;
  }
  if (escapeActive && e.keycode === UiohookKey.Escape) {
    if (!escapeHeld) {
      escapeHeld = true;
      callbacks?.onCancel();
    }
  }
}

function onHookKeyup(e: UiohookKeyboardEvent): void {
  trackModifier(e.keycode, false);
  if (parsedHotkey && e.keycode === parsedHotkey.keycode) comboHeld = false;
  if (e.keycode === UiohookKey.Escape) escapeHeld = false;

  if (isCtrlKeycode(e.keycode)) {
    const now = Date.now();
    const wasCleanTap = !ctrlTapDirty && ctrlDownAt > 0 && now - ctrlDownAt <= TAP_MAX_DOWN_MS;
    ctrlDownAt = 0;
    if (!wasCleanTap) {
      lastCleanTapAt = 0;
      return;
    }
    const physical = physicalModifiers();
    const otherModifierDown =
      modifierDownNow('alt', physical) ||
      modifierDownNow('shift', physical) ||
      modifierDownNow('meta', physical);
    if (otherModifierDown) {
      lastCleanTapAt = 0;
      return;
    }
    if (lastCleanTapAt && now - lastCleanTapAt <= TAP_WINDOW_MS) {
      lastCleanTapAt = 0;
      console.log(`[hotkey] ${new Date().toISOString().slice(11, 23)} fired via double-Ctrl tap`);
      callbacks?.onToggle();
    } else {
      lastCleanTapAt = now;
    }
  }
}

function ensureHookRunning(): boolean {
  if (hookRunning) return true;
  try {
    uIOhook.on('keydown', onHookKeydown);
    uIOhook.on('keyup', onHookKeyup);
    uIOhook.start();
    hookRunning = true;
  } catch (err) {
    console.error('[hotkeys] uiohook failed to start, falling back to globalShortcut only:', err);
  }
  return hookRunning;
}

export function initHotkeys(
  accelerator: string,
  cbs: HotkeyCallbacks,
): { ok: boolean; reason?: string } {
  callbacks = cbs;
  return applyHotkey(accelerator);
}

/** (Re-)register the toggle hotkey on both mechanisms. ok when at least one works. */
export function applyHotkey(accelerator: string): { ok: boolean; reason?: string } {
  if (!callbacks) return { ok: false, reason: 'hotkeys not initialized' };

  if (currentAccelerator) {
    globalShortcut.unregister(currentAccelerator);
    currentAccelerator = null;
  }

  // Path 1: RegisterHotKey — best effort (it consumes the keystroke when it works).
  let registered = false;
  try {
    registered = globalShortcut.register(accelerator, () => {
      console.log(`[hotkey] ${new Date().toISOString().slice(11, 23)} fired via RegisterHotKey`);
      callbacks?.onToggle();
    });
  } catch {
    registered = false;
  }
  if (registered) currentAccelerator = accelerator;

  // Path 2: low-level hook — survives IME interference.
  const parsed = parseAccelerator(accelerator);
  parsedHotkey = parsed;
  comboHeld = false;
  const hooked = parsed !== null && ensureHookRunning();

  if (!registered && !hooked) {
    return {
      ok: false,
      reason: 'Không đăng ký được phím tắt này (bị chiếm hoặc cú pháp không hợp lệ).',
    };
  }
  return { ok: true };
}

/**
 * Escape must react system-wide ONLY while a dictation session is active.
 * The hook path checks the flag; globalShortcut registers/unregisters so Esc
 * isn't swallowed from other apps when idle.
 */
export function setEscapeActive(active: boolean): void {
  if (active === escapeActive) return;
  escapeActive = active;
  escapeHeld = false;
  try {
    if (active) {
      globalShortcut.register('Escape', () => callbacks?.onCancel());
    } else {
      globalShortcut.unregister('Escape');
    }
  } catch {
    /* hook path still covers Esc */
  }
}

export function unregisterAll(): void {
  globalShortcut.unregisterAll();
  currentAccelerator = null;
  escapeActive = false;
  if (hookRunning) {
    try {
      uIOhook.stop();
    } catch {
      /* already stopped */
    }
    hookRunning = false;
  }
}
