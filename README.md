<div align="center">

<img src="media/icon.png" alt="DinoRoom" width="96" height="96" />

# DinoRoom

**Phòng chat đa agent ngay trong VS Code / Antigravity** — nơi **Claude Code**, **Codex** và **Antigravity (Gemini)** phối hợp như một đội ngũ kỹ thuật thực thụ, còn bạn là CEO giao việc và ra quyết định.

![Version](https://img.shields.io/badge/version-0.1.1-blue?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)
![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.95.0-007ACC?style=flat-square&logo=visualstudiocode&logoColor=white)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-555?style=flat-square)

[Tính năng](#tính-năng-nổi-bật) ·
[Cơ chế hoạt động](#cơ-chế-hoạt-động) ·
[Cài đặt](#cài-đặt) ·
[Cách dùng](#cách-dùng) ·
[An toàn & Quyền](#an-toàn--chế-độ-quyền-truy-cập) ·
[Cấu hình](#cấu-hình-dinoroom) ·
[Phát triển](#phát-triển--cấu-trúc-dự-án)

</div>

---

## Vì sao dùng DinoRoom?

- **Dùng chính gói đăng ký của bạn:** Gọi trực tiếp các CLI chính thức (`claude -p`, `codex exec`, `agy -p`) như tiến trình con — **không trích xuất token**, **không cần API key riêng**.
- **Điều phối tiết kiệm hạn mức:** Đánh giá độ khó và lĩnh vực công việc rồi phân bổ sang agent phù hợp, tự cân bằng theo % quota đã dùng.
- **An toàn mặc định, ưu tiên Windows:** Mặc định quyền **Chỉ đọc** (`readonly`), tắt **Tự chạy** (`autopilot = false`), xử lý chuẩn `.exe`/`.cmd`, không dùng `shell: true` với nội dung người dùng và tắt trọn cây tiến trình con khi bấm Dừng.
- **Trải nghiệm tiếng Việt gốc:** Giao diện, gợi ý, thông báo điều phối và hướng dẫn gửi cho agent mặc định bằng tiếng Việt (chuyển nhanh sang `en`, `ru` hoặc `auto` theo VS Code).

## Tính năng nổi bật

- **Tự động điều phối (`Auto`):** Khi không gắn `@mention`, bộ điều phối đánh giá độ khó (`trivial → critical`) và lĩnh vực (`code`, `frontend`, `design`, `research`, `writing`, `marketing`, `planning`, `data`, `other`) bằng model rẻ hoặc từ khoá (`dinoroom.routing.classifier`: `llm` / `heuristic`). Người thực hiện được chọn theo thứ tự ưu tiên `dinoroom.routing.affinity` kết hợp hạn mức còn lại.
- **Chế độ Đội & Trưởng nhóm (`Team`):** Chọn **Trưởng nhóm** ngay trên thanh công cụ (`Tự chọn` mặc định, `Gemini`, `Claude`, `Codex`). Trưởng nhóm lập kế hoạch và chia việc theo thế mạnh; nhiệm vụ khác agent chạy song song, cùng agent chạy tuần tự theo phụ thuộc. Tin kế hoạch và tin kiểm tra luôn gắn nhãn **Trưởng nhóm**. Nếu agent được chọn chưa cài, đang tắt hoặc hết hạn mức (lỗi hết quota hoặc cửa sổ 5h/tuần `>= 97%`), DinoRoom tự chọn lại như cũ và thông báo rõ trong chat.
- **Tự chạy (`Autopilot`):** Tắt mặc định. Khi bật, đội tự lặp chu trình `kế hoạch → thực thi → kiểm tra` tối đa `dinoroom.team.maxIterations` vòng (mặc định `5`) cho tới khi đạt mục tiêu, cần bạn quyết định, hết hạn mức hoặc có tin nhắn mới.
- **Thảo luận, Phản biện, Review chéo & Mạnh hơn:**
  - Chế độ **Thảo luận** (`Brainstorm`) cho các agent trả lời độc lập rồi tổng hợp điểm đồng thuận, bất đồng và câu hỏi cho CEO.
  - **Phản biện thêm** mở vòng góp ý mới dựa trên các câu trả lời trước.
  - **Review** nhờ agent khác hãng kiểm tra ở chế độ **Chỉ đọc**; **Sửa ngay** gửi lại nhận xét cho tác giả gốc.
  - **Mạnh hơn** chạy lại yêu cầu với cùng agent ở bậc model/effort cao hơn 1 nấc.
  - Agent có thể chuyền lượt cho nhau qua `@mention` tối đa `dinoroom.team.maxHandoffs` lần liên tiếp (mặc định `6`, đặt `0` để tắt).
- **Theo dõi trực quan:**
  - **Run Board** theo dõi tiến độ từng nhiệm vụ trong kế hoạch đội.
  - **Tool Steps** hiển thị từng thao tác đọc/sửa/chạy lệnh của agent kèm trạng thái và thời gian.
  - **Turn Diff (`CodeDiff`)** chỉ hiện phần file thay đổi phát sinh trong từng lượt chạy (tự động loại trừ các chỉnh sửa bẩn có sẵn từ trước, hỗ trợ cả dự án git lẫn non-git).
  - **Status Strip** phía trên khung nhập cho biết agent nào đang chạy và các mục đang chờ bạn xử lý (lỗi chưa được giải quyết, báo cáo `blocked` hoặc câu hỏi cần trả lời).
- **Hạn mức gói & Ghim model:** Thẻ agent ở đầu khung chat hiển thị % hạn mức **còn lại** (5 giờ / tuần) đọc trực tiếp từ CLI mà không tốn lượt gọi model (`claude -p /usage`, `codex app-server`, `agy -p /usage`). Khi hết quota, công việc tự động chuyển cho đồng đội còn hạn mức (hoặc dùng nút **Chuyển người** / **Đã có hạn mức lại**). Bấm vào thẻ agent để ghim model cố định (ưu tiên hơn bảng `dinoroom.models`).
- **Tiện ích làm việc hàng ngày:** 3 mức chi (`Tiết kiệm` / `Cân bằng` / `Tối đa`), hàng chờ tin nhắn khi đội đang bận, bấm mở nhanh đường dẫn file dạng `src/app.ts:42` trong câu trả lời, lưu lịch sử chat riêng cho từng workspace.

## Cơ chế hoạt động

```mermaid
flowchart LR
    CEO["CEO gửi yêu cầu"] --> Plan["Trưởng nhóm lập kế hoạch (Chỉ đọc)"]
    Plan --> Run["Thực thi song song theo agent & phụ thuộc"]
    Run --> Check["Trưởng nhóm kiểm tra kết quả & Turn Diff"]
    Check -->|"Đạt mục tiêu / Cần CEO"| Done["Trả kết quả cho CEO"]
    Check -->|"Cần vòng tiếp (Autopilot)"| Plan
```

## Cài đặt

### 1. Cài đặt và đăng nhập CLI chính thức

Bạn chỉ cần cài ít nhất **một** trong ba CLI sau (chạy tốt với bất kỳ tập con nào):

| Agent | CLI | Ghi chú |
|---|---|---|
| **Claude Code** | `claude` | Chạy `claude -p`, đọc hạn mức bằng `claude -p /usage` |
| **OpenAI Codex** | `codex` | Chạy `codex exec`, đọc hạn mức bằng `codex app-server` |
| **Antigravity (Gemini)** | `agy` | Chạy `agy -p`, đọc hạn mức bằng `agy -p /usage` |

DinoRoom tự tìm binary trong `PATH` và `~/.local/bin` (trên Windows ưu tiên `.exe` rồi tới `.cmd`). Nếu CLI nằm ở thư mục khác, đặt đường dẫn trực tiếp qua `dinoroom.agents.claude.path`, `dinoroom.agents.codex.path`, `dinoroom.agents.gemini.path`.

### 2. Cài đặt Extension

**Từ file `.vsix`:**

```bash
code --install-extension dinoroom.vsix
```

Hoặc trong VS Code / Antigravity: mở panel **Extensions** → menu `...` → **Install from VSIX...** → chọn `dinoroom.vsix`.

**Build từ mã nguồn:**

```bash
npm ci
npm run package   # xuất file dinoroom.vsix
```

## Cách dùng

1. Mở một thư mục dự án trong VS Code / Antigravity và **tin cậy thư mục** (Workspace Trust).
2. Bấm biểu tượng **DinoRoom** trên Activity Bar để mở khung chat.
3. Chọn **Chế độ** (`Tự động` / `Đội` / `Thảo luận`), **Mức chi**, **Quyền truy cập** và (khi ở chế độ **Đội**) **Trưởng nhóm**, sau đó gửi yêu cầu.
4. Bấm vào thẻ agent ở đầu khung chat để xem chi tiết hạn mức hoặc ghim model cố định.

### Phím tắt `@mention`

| Cú pháp | Tác dụng |
|---|---|
| `@claude`, `@codex`, `@gemini` | Gọi trực tiếp agent (gắn nhiều `@mention` sẽ chạy song song) |
| `@all`, `@tatca`, `@alll` | Mở vòng thảo luận cho tất cả agent đang sẵn sàng |
| `src/app.ts:42` | Bấm trực tiếp trong câu trả lời để mở file đúng dòng |

## An toàn & Chế độ quyền truy cập

- **Mặc định an toàn:** Quyền truy cập mặc định là **Chỉ đọc** (`readonly`) và **Tự chạy** tắt (`autopilot = false`).
- **Giới hạn theo workspace:** Agent **không chạy** khi chưa mở thư mục dự án hoặc khi đang ở **Chế độ hạn chế** (Restricted Mode). Các khoá `dinoroom.agents.*.path` có phạm vi `application` và nằm trong `restrictedConfigurations`.
- **Thực thi tiến trình an toàn:** Không dùng `shell: true` với nội dung người dùng trên Windows; khi bấm **Dừng**, toàn bộ cây tiến trình con cũng được kết thúc.
- **Không hỏi lại từng thao tác:** DinoRoom không bật hộp thoại xác nhận cho từng lệnh hay lần sửa file — hãy chọn đúng mức quyền trước khi gửi và chỉ dùng **Toàn quyền** cho dự án đáng tin cậy.
- **Thảo luận, phản biện, review và lập kế hoạch** luôn chạy ở chế độ **Chỉ đọc**.

| Mức quyền | Claude Code | Codex | Antigravity (`agy`) |
|---|---|---|---|
| **Chỉ đọc** | `dontAsk` + danh sách cho phép (`Read`, `Grep`, `Glob`, `WebSearch`, `WebFetch`, `git status/diff/log/show/branch`, `ls`, `cat`, `head`, `tail`, `wc`, `rg`, `grep`, `tree`, `pwd` — **không có `find`**) | `sandbox_mode="read-only"` + `approval_policy="never"` | `--mode plan` (không chạy shell) |
| **Cho sửa** | `--permission-mode auto` | `sandbox_mode="workspace-write"` + mạng | `--dangerously-skip-permissions --sandbox` |
| **Toàn quyền** | `bypassPermissions` | `sandbox_mode="danger-full-access"` + `approval_policy="never"` | `--dangerously-skip-permissions` |

## Cấu hình (`dinoroom.*`)

| Khoá cấu hình | Mặc định | Mô tả |
|---|---|---|
| `dinoroom.language` | `"vi"` | Ngôn ngữ giao diện & hướng dẫn gửi cho agent (`vi`, `en`, `ru`, `auto`) |
| `dinoroom.agents.<id>.enabled` | `true` | Bật/tắt từng agent (`claude`, `codex`, `gemini`) |
| `dinoroom.agents.<id>.path` | `"claude"` / `"codex"` / `"agy"` | Đường dẫn CLI (`scope: "application"`, bị khoá ở Restricted Mode) |
| `dinoroom.agents.claude.chrome` | `false` | Kết nối Claude với Chrome qua extension Claude in Chrome (`--chrome`) |
| `dinoroom.routing.classifier` | `"llm"` | Phân loại độ khó & lĩnh vực (`llm` bằng model rẻ, hoặc `heuristic` theo từ khoá) |
| `dinoroom.routing.affinity` | xem `package.json` | Thứ tự ưu tiên agent theo từng lĩnh vực |
| `dinoroom.models` | xem `package.json` | Ánh xạ model & effort cho từng độ khó (`trivial` → `critical`) |
| `dinoroom.strengths` | `{}` | Mô tả thế mạnh riêng cho từng agent để bộ điều phối và trưởng nhóm tham khảo |
| `dinoroom.team.maxIterations` | `5` | Số vòng lặp tối đa khi bật **Tự chạy** |
| `dinoroom.team.maxHandoffs` | `6` | Số lần chuyền lượt tối đa giữa các agent qua `@mention` (`0` để tắt) |

## Phát triển & Cấu trúc dự án

```bash
npm ci              # cài dependencies đúng theo lockfile
npm run typecheck   # kiểm tra TypeScript
npm run build       # build extension + webview
npm run watch       # theo dõi thay đổi khi debug (F5)
npm test            # build và chạy test
npm run package     # build production & đóng gói dinoroom.vsix
```

Xem thử giao diện nhanh không cần VS Code bằng cách mở `preview/index.html` qua HTTP server tĩnh (hỗ trợ `?theme=light`, `?empty=1`, `?team=1`, `?quota=1`, `?untrusted=1`, `?lang=en`).

```text
src/
├─ core/             Lõi điều phối (không phụ thuộc VS Code)
│  ├─ agents/        Adapter CLI: claude, codex, gemini
│  ├─ prompts/       Hướng dẫn hệ thống gửi cho agent (vi, en, ru)
│  ├─ diff.ts        Chụp baseline và tính Turn Diff (git & non-git)
│  ├─ orchestrator.ts  Quản lý chat, đội, trưởng nhóm, chuyền lượt, thảo luận
│  ├─ plan.ts        Đọc kế hoạch (team-plan) và trạng thái (team-status)
│  ├─ proc.ts        Tìm binary, spawn an toàn & kill tiến trình con
│  ├─ quota.ts       Nhận diện hết hạn mức và thời điểm reset
│  └─ router.ts      Phân loại nhiệm vụ & chọn agent/model/effort
├─ host/             Controller extension, lưu trữ lịch sử chat & HTML webview
├─ i18n/             Chuỗi giao diện dùng chung host + webview (vi, en, ru)
├─ webview/          Giao diện React (Header, Composer, MessageView, StatusStrip)
│  └─ vendor/        Thành phần SenUI & logo agent (MIT)
└─ test/             Kiểm thử đơn vị, Windows hardening & Team Lead
docs/                Tài liệu lưu trữ của bản gốc (upstream)
```

## Giấy phép & Ghi nhận

- Mã nguồn phát hành theo giấy phép [MIT](LICENSE).
- Các thành phần giao diện tích hợp sẵn thuộc [SenUI](src/webview/vendor/senui/LICENSE) và [vnlogos](src/webview/vendor/vnlogos/LICENSE) (MIT).
- Xem lịch sử thay đổi chi tiết tại [CHANGELOG.md](CHANGELOG.md).

---

Phát triển từ Harness của DimitriyKuschel (MIT) — https://github.com/DimitriyKuschel/harness
