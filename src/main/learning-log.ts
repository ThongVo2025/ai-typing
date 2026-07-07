import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import type { LogEntry } from '../shared/types';

function logFilePath(): string {
  return path.join(app.getPath('userData'), 'learning-log.jsonl');
}

export function appendLogEntry(entry: LogEntry): void {
  try {
    fs.appendFileSync(logFilePath(), `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (err) {
    console.error('[learning-log] append failed:', err);
  }
}

export function openLogFolder(): void {
  const file = logFilePath();
  if (fs.existsSync(file)) {
    shell.showItemInFolder(file);
  } else {
    shell.openPath(path.dirname(file));
  }
}
