// Where is the user actually typing? The overlay must appear on the display of
// the FOCUSED window (keyboard focus), not the display the mouse happens to be
// on — on multi-monitor setups those often differ and the overlay "never shows".

import type { Rectangle } from 'electron';
import log from './logger';

const fdlog = log.scope('focused-display');

interface Win32Bindings {
  getForegroundWindow: () => unknown;
  getWindowRect: (hwnd: unknown, rect: { left: number; top: number; right: number; bottom: number }) => boolean;
}

let bindings: Win32Bindings | null = null;
let loadFailed = false;

function loadBindings(): Win32Bindings | null {
  if (bindings) return bindings;
  if (loadFailed) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');
    koffi.struct('AITYPING_RECT', {
      left: 'int32',
      top: 'int32',
      right: 'int32',
      bottom: 'int32',
    });
    const user32 = koffi.load('user32.dll');
    bindings = {
      getForegroundWindow: user32.func('void *GetForegroundWindow()'),
      getWindowRect: user32.func('bool GetWindowRect(void *hwnd, _Out_ AITYPING_RECT *rect)'),
    };
    return bindings;
  } catch (err) {
    fdlog.error('koffi bindings failed:', err);
    loadFailed = true;
    return null;
  }
}

/** Bounds of the currently-focused top-level window, or null when unavailable. */
export function getForegroundWindowRect(): Rectangle | null {
  const b = loadBindings();
  if (!b) return null;
  try {
    const hwnd = b.getForegroundWindow();
    if (!hwnd) return null;
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!b.getWindowRect(hwnd, rect)) return null;
    const width = rect.right - rect.left;
    const height = rect.bottom - rect.top;
    if (width <= 0 || height <= 0) return null;
    return { x: rect.left, y: rect.top, width, height };
  } catch {
    return null;
  }
}
