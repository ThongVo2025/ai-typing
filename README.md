# AI Typing — Nhập liệu bằng giọng nói + luyện tiếng Anh (Windows)

Bấm phím tắt trong **bất kỳ app nào** (chat, email, tài liệu…), nói một câu tiếng Anh, app sẽ:

1. Chuyển giọng nói thành text (Deepgram nova-3, hiện transcript trực tiếp khi đang nói)
2. Sửa ngữ pháp + làm câu tự nhiên hơn (Claude)
3. Chèn kết quả vào đúng chỗ con trỏ đang đứng — **tiếng Anh đã sửa** hoặc **bản dịch tiếng Việt** (tùy cài đặt)
4. Đọc lại câu tiếng Anh đã sửa (TTS Deepgram Aura-2) để luyện nghe
5. Hiện toast tóm tắt lỗi (kèm giải thích tiếng Việt) và lưu vào nhật ký học tập

## Cách dùng

| Thao tác | Phím |
|---|---|
| Bắt đầu / kết thúc nói | **Gõ nhanh `Ctrl` 2 lần** hoặc `Ctrl+Alt+Space` (đổi được trong Cài đặt) |
| Hủy giữa chừng | `Esc` (chỉ bị app bắt khi đang có phiên hoạt động) |
| Mở Cài đặt | Double-click icon ở khay hệ thống |

> App tự khởi động cùng Windows (mặc định bật) — tắt được trong Cài đặt.

> Dùng **double-tap Ctrl** khi đang gõ với Unikey/EVKey — bộ gõ tiếng Việt can thiệp
> tổ hợp Ctrl+Alt+phím (nuốt/tiêm sự kiện modifier) nên tổ hợp có thể trượt, còn phím
> Ctrl đơn lẻ luôn đi qua nguyên vẹn. Ghi âm tự hủy sau 90 giây nếu quên dừng.

## Yêu cầu & cài đặt lần đầu

Lần đầu mở app, **wizard chào mừng** sẽ dẫn dắt qua từng bước: dán Deepgram key →
chọn bộ sửa câu → test mic → học phím tắt → xong. Phần dưới đây là hướng dẫn thủ công
để tham khảo (dùng khi cần đổi lại cấu hình từ Cài đặt).

1. **Deepgram API key** (nhận dạng giọng nói + đọc câu): đăng ký miễn phí tại
   [console.deepgram.com/signup](https://console.deepgram.com/signup) (tặng $200 credit, không cần thẻ)
   → **API Keys** → **Create a New API Key** → dán vào Cài đặt.
2. **Bộ sửa câu** — chọn một trong hai (mục *Bộ sửa câu & dịch* trong Cài đặt):
   - **Claude Code trên máy** (mặc định): dùng lệnh `claude -p` với tài khoản Claude Code bạn đã
     đăng nhập — không cần API key, mỗi câu mất ~10 giây (model Haiku).
   - **Anthropic API**: cần key từ [console.anthropic.com](https://console.anthropic.com)
     (nạp tối thiểu $5) — nhanh hơn (~2–3 giây), dùng `claude-opus-4-8` structured outputs.
3. **Quyền micro của Windows**: bật *Settings → Privacy & security → Microphone →
   Let desktop apps access your microphone*.

## Chạy dev

```sh
npm install
npm start          # chạy app dev (Electron Forge + Vite)
npm run typecheck  # tsc --noEmit
```

## Đóng gói

```sh
npm run make
```

- Bộ cài: `out\make\squirrel.windows\x64\AI Typing-1.0.0 Setup.exe` — cài vào
  `%LocalAppData%\ai_typing`.
- Bản portable (ZIP, không cần cài): `out\make\zip\win32\`.

## Khắc phục sự cố

- Log của app: `%AppData%\ai-typing\logs\main.log` (tự xoay vòng, giữ `main.old.log`).
- Nhật ký học tập không đổi: `%APPDATA%/ai-typing/learning-log.jsonl`.
- Nếu cài đặt (Setup.exe) lỗi, xem `%LocalAppData%\SquirrelTemp\SquirrelSetup.log`.

## Kiến trúc (tóm tắt)

- **Hotkey 3 lớp** (`src/main/hotkeys.ts`): (1) `globalShortcut` (RegisterHotKey — nuốt được
  phím nhưng bị Unikey/EVKey chặn khi đang gõ), (2) low-level hook `uiohook-napi` với so khớp
  modifier qua `GetAsyncKeyState` + lịch sử 300ms (chống chiêu "modifier lifting" của IME),
  (3) **double-tap Ctrl** — đáng tin nhất vì IME không bao giờ chặn Ctrl đơn. Debounce 350ms
  trong session khử trùng lặp giữa các lớp.
- **Main process** (`src/main/`): global hotkey → `session.ts` (state machine
  `idle → connecting → recording → finalizing → correcting → inserting → speaking`) →
  Deepgram live WS (`stt-deepgram.ts`) → Claude (`claude-code-processor.ts` /
  `claude-processor.ts`) → chèn text (`inserter/` — clipboard-swap + Win32 `SendInput`
  qua koffi, fallback PowerShell SendKeys) → TTS (`tts-deepgram.ts`) → JSONL log.
- **Warm Deepgram socket** (`src/main/stt-warm.ts`): giữ sẵn 1 kết nối WS bằng KeepAlive
  giữa các phiên nói, để bấm phím tắt là nghe ngay chứ không phải chờ bắt tay TLS/WS mỗi lần.
- **TTS song song với chèn text**: đọc lại câu (Aura-2) được tổng hợp cùng lúc với lúc chèn
  text vào con trỏ, thay vì chờ chèn xong mới bắt đầu — giảm thời gian tới lúc nghe được.
- **Session watchdog** (`session.ts`): timer canh mỗi state, force-cancel nếu kẹt quá lâu ở
  một bước (connecting/recording/...) — chống treo phiên vô thời hạn.
- **Wizard first-run** (`src/renderer/wizard/`): 5 bước dẫn dắt cài đặt lần đầu (key → bộ sửa
  câu → test mic → phím tắt → xong), chạy độc lập với Settings renderer.
- **Overlay renderer** (`src/renderer/overlay/`): cửa sổ luôn-trên-cùng, không bao giờ
  cướp focus (`focusable:false` + `showInactive()`); thu mic bằng AudioWorklet
  (Float32 → Int16 PCM 16 kHz) đẩy qua IPC; phát TTS.
- **Settings renderer** (`src/renderer/settings/`): key (mã hóa bằng `safeStorage`),
  provider, hotkey, chế độ chèn, TTS — giọng đọc mặc định `aura-2-odysseus-en` (đổi được
  trong Cài đặt).
- API key **không bao giờ** vào renderer; toàn bộ IPC khai báo trong `src/shared/ipc-channels.ts`.

## Lưu ý đã biết

- `package.json` có `overrides: { "extract-zip": "npm:@electron-internal/extract-zip" }` —
  bắt buộc trên Node 24: bản `extract-zip` gốc (yauzl/fd-slicer) làm event loop cạn giữa
  chừng khi giải nén Electron lúc `npm run make`, process thoát im lặng với exit code 0.
- `forge.config.ts` có hook `packageAfterCopy` copy `koffi`, `@koromix/koffi-win32-x64`, `ws`
  vào bản đóng gói — plugin Vite của Forge loại toàn bộ `node_modules` khỏi package, nên mọi
  module external trong `vite.main.config.ts` phải được copy lại thủ công ở đây.

- Kỹ thuật chèn dùng clipboard tạm thời: clipboard manager (Ditto, Win+V history) sẽ
  ghi lại nội dung được chèn.
- Nếu chèn thất bại, kết quả được **giữ trong clipboard** để bạn tự dán (Ctrl+V).
- Nhật ký học tập: `%APPDATA%/ai-typing/learning-log.jsonl` (mở nhanh từ Cài đặt) —
  nguồn dữ liệu cho tính năng ôn tập cá nhân hóa (giai đoạn 2).
- Bản portable (ZIP) **không hỗ trợ** tự khởi động cùng Windows (không có `Update.exe` của
  Squirrel để trỏ tới) — cần dùng bản cài `Setup.exe` nếu muốn tính năng này.
