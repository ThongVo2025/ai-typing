import log from 'electron-log/main';
import { app, dialog } from 'electron';

export function initLogging(): void {
  log.initialize();
  log.transports.file.level = 'info';
  log.transports.file.maxSize = 5 * 1024 * 1024; // rotates to main.old.log
  log.transports.console.level = app.isPackaged ? false : 'debug';

  let dialogShown = false;
  process.on('uncaughtException', (err) => {
    log.error('[fatal] uncaughtException:', err);
    if (!dialogShown) { // guard against dialog storms
      dialogShown = true;
      dialog.showErrorBox(
        'AI Typing — lỗi nghiêm trọng',
        `${err?.stack ?? err}\n\nApp vẫn chạy — nếu hỏng, thoát từ khay hệ thống rồi mở lại.`,
      );
    }
  });
  process.on('unhandledRejection', (reason) => log.error('[fatal] unhandledRejection:', reason));
}
export default log;
