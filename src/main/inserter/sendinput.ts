// Synthesize Ctrl+V via Win32 SendInput through koffi FFI.
// koffi ships prebuilt N-API binaries — no electron-rebuild required — but it
// must load lazily and be allowed to fail (the PowerShell fallback covers it).

type SendInputFn = (count: number, inputs: unknown[], size: number) => number;

interface KoffiBindings {
  sendInput: SendInputFn;
  inputSize: number;
}

let bindings: KoffiBindings | null = null;
let loadError: Error | null = null;

function loadBindings(): KoffiBindings {
  if (bindings) return bindings;
  if (loadError) throw loadError;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi');

    // Win32 INPUT struct (x64: 4 bytes type + 4 padding + 32-byte union = 40).
    // koffi computes alignment/padding itself; we just declare the real shapes.
    const MOUSEINPUT = koffi.struct('AITYPING_MOUSEINPUT', {
      dx: 'long',
      dy: 'long',
      mouseData: 'uint32',
      dwFlags: 'uint32',
      time: 'uint32',
      dwExtraInfo: 'uintptr_t',
    });
    const KEYBDINPUT = koffi.struct('AITYPING_KEYBDINPUT', {
      wVk: 'uint16',
      wScan: 'uint16',
      dwFlags: 'uint32',
      time: 'uint32',
      dwExtraInfo: 'uintptr_t',
    });
    const HARDWAREINPUT = koffi.struct('AITYPING_HARDWAREINPUT', {
      uMsg: 'uint32',
      wParamL: 'uint16',
      wParamH: 'uint16',
    });
    const INPUT_UNION = koffi.union('AITYPING_INPUT_UNION', {
      mi: MOUSEINPUT,
      ki: KEYBDINPUT,
      hi: HARDWAREINPUT,
    });
    const INPUT = koffi.struct('AITYPING_INPUT', {
      type: 'uint32',
      u: INPUT_UNION,
    });

    const user32 = koffi.load('user32.dll');
    const sendInput: SendInputFn = user32.func(
      'unsigned int SendInput(unsigned int cInputs, AITYPING_INPUT *pInputs, int cbSize)',
    );

    bindings = { sendInput, inputSize: koffi.sizeof(INPUT) };
    return bindings;
  } catch (err) {
    loadError = err as Error;
    throw loadError;
  }
}

const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const VK_CONTROL = 0x11;
const VK_V = 0x56;

function keyEvent(vk: number, up: boolean) {
  return {
    type: INPUT_KEYBOARD,
    u: {
      ki: {
        wVk: vk,
        wScan: 0,
        dwFlags: up ? KEYEVENTF_KEYUP : 0,
        time: 0,
        dwExtraInfo: 0,
      },
    },
  };
}

/** Press Ctrl+V into whatever window currently has keyboard focus. Throws on failure. */
export function sendCtrlV(): void {
  const { sendInput, inputSize } = loadBindings();
  const inputs = [
    keyEvent(VK_CONTROL, false),
    keyEvent(VK_V, false),
    keyEvent(VK_V, true),
    keyEvent(VK_CONTROL, true),
  ];
  const injected = sendInput(inputs.length, inputs, inputSize);
  if (injected !== inputs.length) {
    throw new Error(`SendInput injected ${injected}/${inputs.length} events`);
  }
}
