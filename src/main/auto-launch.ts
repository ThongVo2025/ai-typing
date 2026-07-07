import { app } from 'electron';
import path from 'node:path';

/**
 * Windows login item via the Squirrel pattern: point at the stable Update.exe
 * (the app exe path changes every update: app-1.0.0, app-1.0.1, ...).
 * No-op in dev and on non-Windows so `npm start` never touches login items.
 */
export function applyAutoLaunch(enabled: boolean): void {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  const exeName = path.basename(process.execPath); // "ai-typing.exe"
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: updateExe,
    args: ['--processStart', `"${exeName}"`, '--process-start-args', '"--hidden"'],
  });
}
