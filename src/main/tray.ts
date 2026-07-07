import { app, Menu, nativeImage, Tray } from 'electron';
import { showSettings } from './windows';

let tray: Tray | null = null;

/** 16x16 BGRA microphone-ish dot so we don't need an asset file during dev. */
function buildTrayImage(): Electron.NativeImage {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = 7.5;
  const cy = 7.5;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const d = Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
      if (d <= 6.5) {
        const i = (py * size + px) * 4;
        const inner = d <= 3 ? 255 : 200;
        buf[i] = 246; // B
        buf[i + 1] = 130; // G
        buf[i + 2] = 59; // R
        buf[i + 3] = inner; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

export function createTray(options: { onTestOverlay: () => void }): Tray {
  tray = new Tray(buildTrayImage());
  tray.setToolTip('AI Typing — voice typing & English coach');

  const menu = Menu.buildFromTemplate([
    { label: 'Cài đặt…', click: () => showSettings() },
    { label: 'Test overlay (3s)', click: () => options.onTestOverlay() },
    { type: 'separator' },
    {
      label: 'Thoát',
      click: () => {
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => showSettings());
  return tray;
}
