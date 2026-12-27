# Nhật ký thay đổi — DinoRoom

> Lịch sử phiên bản trước khi phát triển DinoRoom được lưu tại `docs/CHANGELOG-upstream.md`.

## 0.1.2

- **Đổi publisher:** Chuyển `publisher` sang `dinosaur13` (ID extension: `dinosaur13.dinoroom`) và cập nhật lệnh mở cài đặt `@ext:dinosaur13.dinoroom`.
- **Cập nhật icon extension:** Thay `media/icon.png` bằng `branding/dinoroom-round-128.png` (giữ nguyên icon thanh bên `media/icon.svg`).
- **Tránh cảnh báo sai từ secret scanner:** Tách chuỗi token giả trong `src/test/telegram.test.ts` và `src/test/windows.test.ts` thành nhiều phần ghép lúc chạy test.

## 0.1.1

- **Tuỳ chọn Trưởng nhóm cho chế độ Đội:** Thêm bộ chọn **Trưởng nhóm** (`Tự chọn` mặc định, `Gemini`, `Claude`, `Codex`) trên thanh công cụ khi ở chế độ Đội.
- **Tự chọn lại kèm thông báo:** Khi agent được chọn làm trưởng nhóm chưa cài, đang tắt hoặc hết hạn mức (lỗi hết quota hoặc cửa sổ `>= 97%`), DinoRoom tự động chuyển về cơ chế tự chọn như cũ và thông báo trong chat.
- **Nhãn Trưởng nhóm:** Hiển thị nhãn **Trưởng nhóm** trên tin kế hoạch (`plan`) và tin kiểm tra (`report`).
- **Tài liệu & bản dịch:** Viết lại `README.md` và `CHANGELOG.md` bằng tiếng Việt cho DinoRoom, đổi mô tả extension sang tiếng Việt trong `package.nls*.json`, chuyển tài liệu gốc vào `docs/`.

## 0.1.0

- Ra mắt **DinoRoom**, phát triển từ Harness của DimitriyKuschel (MIT), giữ nguyên `LICENSE` và các ID nội bộ.
- **An toàn & tương thích Windows:** Xử lý `.exe`/`.cmd` trong `resolveBinary`/`spawn`, không dùng `shell: true` với nội dung người dùng, tắt cả tiến trình con khi bấm Dừng; đặt `scope: "application"` cho `dinoroom.agents.*.path`; bỏ `find` khỏi chế độ chỉ đọc của Claude; chặn chạy agent khi chưa mở workspace; đặt mặc định **Chỉ đọc** (`readonly`) và tắt **Tự chạy** (`autopilot = false`).
- **Giao diện tiếng Việt:** Đặt tiếng Việt làm ngôn ngữ mặc định (`dinoroom.language`), thêm `package.nls.vi.json`, hỗ trợ alias `@tatca`/`@alll`, dùng biến màu `--vscode-*`, tích hợp thành phần SenUI và logo agent.
- **Tạm ẩn Telegram:** Đóng gói với cờ tắt để xem xét lại quyền **Toàn quyền** từ xa ở bản sau (xem `ROADMAP.md`).
