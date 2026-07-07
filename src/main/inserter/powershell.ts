import { execFile } from 'node:child_process';

/**
 * Zero-native-dependency fallback: simulate Ctrl+V via Windows Forms SendKeys.
 * Slower (~1-2s process spawn) but immune to FFI/ABI problems.
 */
export function sendCtrlVPowerShell(): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')",
      ],
      { windowsHide: true, timeout: 10_000 },
      (error) => {
        if (error) reject(error);
        else resolve();
      },
    );
  });
}
