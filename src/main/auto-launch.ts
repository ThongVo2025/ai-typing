import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import log from './logger';

const alog = log.scope('auto-launch');

/**
 * Windows login item via the Squirrel pattern: point at the stable Update.exe
 * (the app exe path changes every update: app-1.0.0, app-1.0.1, ...).
 * No-op in dev and on non-Windows so `npm start` never touches login items.
 * Never throws: auto-launch is a nice-to-have and must not kill boot.
 */
export function applyAutoLaunch(enabled: boolean): void {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
    if (!fs.existsSync(updateExe)) {
      // MakerZIP portable build: packaged, but no Squirrel Update.exe to point at.
      alog.warn('Update.exe not found (portable build?) — auto-launch unavailable');
      return;
    }
    const exeName = path.basename(process.execPath); // "ai-typing.exe"
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: updateExe,
      args: ['--processStart', `"${exeName}"`, '--process-start-args', '"--hidden"'],
    });
  } catch (err) {
    // e.g. Run registry key blocked by group policy — log and carry on.
    alog.warn('setLoginItemSettings failed:', err);
  }
}
