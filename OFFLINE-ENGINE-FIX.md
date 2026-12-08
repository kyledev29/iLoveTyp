# Sửa lỗi: "The Typst engine could not start." khi load offline

## Nguyên nhân gốc

Lỗi **không phải** do engine hỏng. Nó xảy ra khi **bộ nhớ cache offline bị thiếu file**:

- Toàn bộ ứng dụng (37 MB, 34 file) được tải về Cache Storage lúc Setup. Danh sách file được tải
  theo thứ tự alphabet: `assets/` → `fonts/` → `icons/` → … → và **`wasm/` là nhóm cuối cùng**.
  Nếu quá trình tải bị ngắt giữa chừng (mạng rớt, đóng tab, bấm "Skip", hoặc trình duyệt tự dọn
  cache khi thiếu dung lượng), app shell + font vẫn còn trong cache nhưng **các file engine
  `wasm/compiler/part-*.bin` bị thiếu**.
- Khi mở app offline, service worker trả app shell từ cache bình thường (UI hiện lên),
  nhưng worker biên dịch không tải được wasm của engine → init lỗi → hiện đúng thông báo
  *"The Typst engine could not start."* mà không nói cho người dùng biết phải làm gì.

Đã tái hiện lỗi trong trình duyệt thật (Chromium, tắt hẳn server):
xóa 6 file `wasm/` khỏi cache → mở project offline → lỗi xuất hiện y hệt.

## Đã sửa gì

| File | Thay đổi |
| --- | --- |
| `src/offline/assets.ts` | Thêm `cacheHealth()`: đối chiếu Cache Storage với `precache-manifest.json`, trả về danh sách file còn thiếu. |
| `src/pages/Editor.tsx` | (1) Khi engine lỗi, **hiện cả message lỗi thật** (trước đây bị nuốt mất — ví dụ `Failed to fetch`). (2) Nếu cache thiếu file → hiện cảnh báo rõ: *"The offline cache is incomplete: X of Y files are missing…"* kèm hướng dẫn. (3) Khi người dùng ra mạng và bản tải về hoàn tất, engine **tự khởi động lại**, không cần bấm Retry. |
| `src/i18n/en.ts` | Thêm 2 chuỗi `editor.status.engineCacheBroken` / `engineCacheFix`. |
| `scripts/sw.template.js` | Lookup navigation dùng `ignoreSearch: true` — PWA cài vào máy có thể mở `start_url` kèm query parameter (`/?…`); trước đây offline sẽ dính trang trắng vì không khớp key cache. |

## Cách tự kiểm tra (đã chạy và pass)

```bash
npm run build && npm run preview   # http://localhost:4173
# 1. Hoàn tất Setup để tải đủ 34 file (cache "ilovetyp-<version>")
# 2. Tắt server (mô phỏng mất mạng tuyệt đối) → mở lại app → mở project:
#    "Compiled in … ms" — engine chạy offline bình thường khi cache đủ.
# 3. Xóa các file /wasm/ trong cache → mở lại offline:
#    lỗi engine kèm thông báo "offline cache is incomplete: 6 of 34 files missing".
# 4. Bật lại server, tải lại trang → tải về tự chạy tiếp → engine tự khởi động → "Compiled".
# 5. Offline, mở "http://localhost:4173/?foo=bar" → app vẫn mở được (sửa lỗi query param).
```

## Người dùng đang dính lỗi này cần làm gì

1. Kết nối internet, mở app và **ở lại trang chủ 1-2 phút** — app tự tải tiếp phần còn thiếu
   (progress xem trong Settings → Storage, hoặc chạy lại từ Setup).
2. Khi thấy "Offline files saved", tắt mạng và thử lại — engine sẽ mở bình thường.
3. Nếu vẫn lỗi: F12 → Application → Storage → **Clear site data**, vào lại app khi có mạng và
   làm Setup từ đầu (lưu ý: thao tác này xóa cả project lưu trong máy — export trước nếu cần).
