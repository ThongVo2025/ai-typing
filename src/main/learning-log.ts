import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import type { LogEntry } from '../shared/types';
import log from './logger';

const llog = log.scope('learning-log');

const MAX_LOG_BYTES = 5 * 1024 * 1024;
let queue: Promise<void> = Promise.resolve();

function logFilePath(): string {
  return path.join(app.getPath('userData'), 'learning-log.jsonl');
}

export function appendLogEntry(entry: LogEntry): void {
  const line = `${JSON.stringify(entry)}\n`;
  queue = queue
    .then(async () => {
      const file = logFilePath();
      const stat = await fs.promises.stat(file).catch(() => null);
      if (stat && stat.size > MAX_LOG_BYTES) {
        await fs.promises.rm(`${file}.1`, { force: true }); // Windows rename won't overwrite
        await fs.promises.rename(file, `${file}.1`);
      }
      await fs.promises.appendFile(file, line, 'utf8');
    })
    .catch((err) => llog.warn('append failed:', err));
}

export function openLogFolder(): void {
  const file = logFilePath();
  if (fs.existsSync(file)) {
    shell.showItemInFolder(file);
  } else {
    shell.openPath(path.dirname(file));
  }
}
