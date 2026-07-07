import { clipboard } from 'electron';
import type { InsertionStrategy } from '../../shared/types';
import log from '../logger';
import { sendCtrlVPowerShell } from './powershell';
import { sendCtrlV } from './sendinput';

const ilog = log.scope('inserter');

const PASTE_SETTLE_MS = 80; // clipboard write -> paste
const RESTORE_DELAY_MS = 300; // paste -> restore previous clipboard

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Insert `text` at the cursor of the currently-focused external app using the
 * clipboard-swap technique. Returns true when the paste keystroke was delivered.
 *
 * On success the previous clipboard (text or image) is restored. On failure the
 * result text is intentionally LEFT on the clipboard so the user can paste by hand.
 */
export async function insertText(text: string, strategy: InsertionStrategy): Promise<boolean> {
  const previousText = clipboard.readText();
  const previousImage = clipboard.readImage();

  clipboard.writeText(text);
  await delay(PASTE_SETTLE_MS);

  let pasted = false;
  if (strategy === 'clipboard-paste') {
    try {
      sendCtrlV();
      pasted = true;
    } catch (err) {
      ilog.error('SendInput failed, falling back to PowerShell:', err);
    }
  }
  if (!pasted) {
    try {
      await sendCtrlVPowerShell();
      pasted = true;
    } catch (err) {
      ilog.error('PowerShell SendKeys failed:', err);
    }
  }

  if (pasted) {
    await delay(RESTORE_DELAY_MS);
    if (!previousImage.isEmpty()) {
      clipboard.writeImage(previousImage);
    } else {
      clipboard.writeText(previousText);
    }
  }
  return pasted;
}
