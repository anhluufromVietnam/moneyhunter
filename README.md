# 🎡 Money Hunter × Loyalty Green — Hướng dẫn tích hợp & vận hành

> **Money Hunter** là Wheel Provider độc lập: quản lý vòng quay, lượt quay và quà.
> **Loyalty Green** là đối tác: khi người dùng donate thành công, Loyalty Green gọi API để cộng **đúng 01 lượt chơi**, sau đó xin **deeplink dùng 1 lần (hạn 300 giây)** để mở game trong WebView.
> Wheel Engine, Prize Engine, luồng Spin và giao diện `/wheel` được **giữ nguyên** — thay đổi chỉ ở lớp API + Entry Gate + trang quản trị.

**Đọc nhanh:** [Luồng 7 bước](#1-luồng-tích-hợp-7-bước) · [Chạy local trong 2 phút](#2-chạy-local-nhanh-dev-in-memory) · [Tài khoản admin](#3-trang-đăng-nhập--quản-trị-admin) · [API cho đối tác](#4-api-cho-loyalty-green-server--server) · [Biến môi trường](#5-biến-môi-trường) · [Lỗi & xử lý](#7-bảng-mã-lỗi) · [FAQ](#10-faq--troubleshooting)

---

## 1. Luồng tích hợp 7 bước

```mermaid
sequenceDiagram
    autonumber
    participant LG as Loyalty Green (server)
    participant MH as Money Hunter API
    participant WV as WebView (app Loyalty Green)
    participant W as /wheel (game)

    LG->>MH: POST /v1/trigger {userId, donate_points, request_id}
    Note over MH: Ghi nhận donate, cộng ĐÚNG 01 lượt<br/>request_id = khoá idempotency (retry không cộng lại)
    LG->>MH: POST /v1/session/deeplink {account_id}
    MH-->>LG: {success, deeplink, expires_in: 300}
    Note over MH: Token ngẫu nhiên 32 byte, chỉ lưu SHA-256 hash<br/>dùng 1 lần, hạn 300s, gắn account_id
    LG->>WV: webView.loadUrl(deeplink)
    WV->>MH: GET /entry?token=...
    Note over MH: Kiểm tra hash, hạn dùng, chưa dùng<br/>claim nguyên tử (song song chỉ 1 request thắng)
    MH-->>WV: Set-Cookie mh_session (HttpOnly) + HTTP 302 → /wheel
    WV->>W: GET /wheel (cookie tự gửi)
    W-->>WV: Hiển thị vòng quay
    WV->>MH: POST /v1/spin (cookie) — giữ nguyên như cũ
```

| Bước | Ai gọi | Việc xảy ra |
|---|---|---|
| 1–2 | Loyalty Green → Money Hunter | Donate thành công → `POST /v1/trigger` → cộng **đúng 01 lượt**, lưu `donate_points` + `request_id` |
| 3–4 | Loyalty Green → Money Hunter | `POST /v1/session/deeplink` → nhận deeplink có token 1 lần, hạn 300 giây |
| 5 | WebView | `webView.loadUrl(deeplink)` |
| 6 | Money Hunter Entry Gate | `GET /entry` xác thực token → tạo session cookie → **HTTP 302 → /wheel** |
| 7 | WebView | Tự theo redirect, hiển thị game. **Không cần API đăng nhập riêng, không tự xử lý session** |

### Nguyên tắc bắt buộc (theo spec 27/11/2026)

1. Mỗi giao dịch donate thành công chỉ cộng **đúng 01 lượt**, không phụ thuộc `donate_points` (500 điểm hay 5.000 điểm vẫn là 1 lượt). Giao dịch phải có `donate_points` **≥ 100** (`MIN_DONATE_POINTS`); thiếu hoặc dưới mức này bị từ chối 400 và không cộng lượt — Money Hunter tự chặn, không chỉ dựa vào phía Loyalty Green.
2. Trigger và cấp deeplink là **hai API độc lập**.
3. `request_id` là khoá idempotency: retry cùng `request_id` trả kết quả cũ (`idempotent: true`), **không cộng lại**.
4. Token deeplink: ngẫu nhiên mật mã, **chỉ lưu hash**, hạn **300 giây**, **dùng 1 lần**, gắn đúng `account_id`.
5. WebView tự theo HTTP 302; Loyalty Green không tự lấy/set session.
6. Giữ nguyên Wheel / Spin / Prize.
7. Duy trì tương thích luồng cũ trong giai đoạn chuyển đổi (xem [§6](#6-tương-thích-luồng-cũ)).

---

## 2. Chạy local nhanh (dev, in-memory)

Yêu cầu: Node.js 20.12+.

```bash
git clone <repo> && cd Viettel-Money-Wheel
cp .env.example .env
# Mở .env, đặt ít nhất:
#   ADMIN_PASSWORD=<mật khẩu admin bạn chọn>
#   PARTNER_API_KEY=<khoá đối tác bí mật của bạn>
npm install   # nếu chưa có node_modules (chỉ cần pg khi dùng Postgres)
npm start     # http://localhost:8787
```

> Không có `DATABASE_URL` → chạy bằng bộ nhớ (in-memory): tiện demo/test, **mất dữ liệu khi tắt server**, không có giới hạn kho quà như Postgres. Production bắt buộc có `DATABASE_URL` (`NODE_ENV=production` + thiếu `DATABASE_URL` → server không khởi động).

Mở ngay:

| Trang | URL | Ghi chú |
|---|---|---|
| Đăng nhập admin | http://localhost:8787/login | user mặc định `admin`, mật khẩu = `ADMIN_PASSWORD` trong `.env` của bạn |
| Quản trị + minh hoạ + thử API | http://localhost:8787/admin | tự chuyển về `/login` nếu chưa đăng nhập |
| Vòng quay | http://localhost:8787/wheel | cần vào qua deeplink/entry trước để có cookie |
| Demo cũ | http://localhost:8787/demo | trang minh hoạ cũ, giữ tương thích |
| Kiểm tra sống | http://localhost:8787/healthz | `{"ok":true,...}` |

### Chạy với PostgreSQL (giống production hơn)

```bash
docker compose up -d db          # Postgres 16 ở 127.0.0.1:55432 (chỉ cho dev/test)
# trong .env:
# DATABASE_URL=postgres://mh_dev:mh_dev_only@127.0.0.1:55432/moneyhunter_test
npm run migrate                  # chạy migrations/*.sql theo thứ tự (001, 002, 003...)
npm start
npm run seed:demo                # (tuỳ chọn) seed 20 user DEMO_001..020 trên DB local *_dev/*_test
```

Migrations: `001_init.sql` (users/prizes/spins/ledger/codes/gifts) · `002_demo_points.sql` (điểm demo) · `003_loyalty_green.sql` (thêm cột `donate_points` vào sổ + bảng `deeplink_tokens` chỉ lưu hash).

---

## 3. Trang đăng nhập & quản trị (Admin)

### 3.1 Đăng nhập

1. Mở **`/login`** (hoặc `/admin` — sẽ hiện form đăng nhập).
2. Nhập **Tên đăng nhập** (mặc định `admin`, đổi bằng `ADMIN_USERNAME`) và **Mật khẩu** (= giá trị `ADMIN_PASSWORD` bạn đã đặt trong `.env`/secret manager).

> ⚠️ **Mật khẩu admin không nằm trong mã nguồn, README hay git.** Người vận hành tự đặt `ADMIN_PASSWORD` qua biến môi trường. Nếu server chưa đặt `ADMIN_PASSWORD`, API đăng nhập trả `503 ADMIN_PASSWORD not configured` và trang báo rõ lỗi này.

Bảo vệ đăng nhập: so sánh timing-safe (hash SHA-256 hai phía), cookie phiên admin `mh_admin` là **HttpOnly + SameSite=Lax** (+ `Secure` khi HTTPS), hạn 8 giờ, **khoá tạm 15 phút sau 5 lần sai** theo IP, có nút Đăng xuất.

### 3.2 Sau khi đăng nhập có gì?

| Khu vực | Nội dung |
|---|---|
| **Minh hoạ luồng 7 bước** | Sơ đồ 7 bước Loyalty Green ngay đầu trang |
| **Tổng quan** | Số người dùng, lượt chưa dùng, lượt đã quay, quà đã phát, **tổng điểm donate đã lưu**, số lượt trigger đã ghi |
| **Kho quà** (Postgres) | Tồn kho từng giải, đã phát/còn lại |
| Tab **Người dùng** | Tìm/lọc/sắp xếp, xuất CSV, xem chi tiết từng user (lượt, quà, lịch sử), cộng/trừ lượt thủ công |
| Tab **Sổ donate / trigger** | Mỗi dòng: thời gian, user, `request_id`, nguồn, `donate_points`, lượt cộng, lượt sau. Retry cùng `request_id` không tạo dòng mới |
| Tab **Deeplink tokens** | Token **đã che** (`…xxxxxx` từ hash), tài khoản, thời gian tạo/hết hạn/đã dùng, trạng thái active/used/expired/revoked. **Không bao giờ hiển thị token thật** |
| Tab **Thử API (Playground)** | Thử trigger / retry / deeplink / xem trạng thái / quay thử ngay trên trình duyệt (xem §3.3) |
| Nút **Mở /wheel demo** | Mở vòng quay |

### 3.3 Dùng Playground để minh hoạ (demo 3 phút)

1. Ở tab **Thử API**: giữ user `USR_001`, `donate_points = 500`, `request_id` đã tự sinh → bấm **Gửi trigger** → response hiện `added: 1, idempotent: false`.
2. Bấm **Gửi lại cùng request_id (retry)** → response `idempotent: true`, số lượt **không tăng** → chứng minh chống cộng trùng.
3. Bấm **request_id mới** rồi **Gửi trigger** → cộng thêm đúng 1 lượt.
4. Bấm **Cấp deeplink** → nhận `deeplink` → bấm **Mở link vào game** → trình duyệt qua `/entry` (302) vào thẳng `/wheel` đã có lượt để quay.
5. Dùng lại chính deeplink đó lần 2 (mở lại link cũ) → lỗi `401 invalid or expired token` → chứng minh token dùng 1 lần.
6. Xem lại tab **Sổ donate** và **Deeplink tokens** để đối soát.

Playground gọi qua endpoint quản trị phía server (`/api/admin/playground/*`, bắt buộc cookie admin) nên **`PARTNER_API_KEY` không bao giờ lộ ra trình duyệt**. Khung bên phải luôn có sẵn **curl mẫu để sao chép**.

---

## Gameplay mới: Vòng quay vé/lời chúc + Happy Hour (kể từ `004_gameplay.sql`)

- **Vòng quay `/wheel` có 2 tab gameplay** `[Vòng quay | Happy Hour]` và tab **Quà của tôi**. `POST /v1/spin` giữ nguyên hợp đồng cũ nhưng kết quả **chỉ còn vé Concert (`concert_ticket`) hoặc lời chúc (`try_again`)** — voucher 50k/100k/be không còn phát ở vòng quay (xem Breaking change bên dưới).
- **Vòng quay 12 ô**: 2 ô vé + 10 ô lời chúc (`wheel_slots`). Vé dùng kho `prizes`/`prize_codes` của `concert_ticket`; **hết số cặp hoặc hết mã vé thật thì ô vé tự thành lời chúc**.
- **Happy Hour**: admin tạo nhiều phiên/ngày (`happy_hour_sessions`) với `quota/ngày`, `minGreenPoints`, `costTurns`, nhãn voucher. Claim phải đúng cửa sổ giờ Việt Nam, đủ **Điểm Xanh tích lũy** (= tổng `donate_points` đã ghi qua trigger + điểm giả lập demo nếu có), đủ lượt để trừ đúng `costTurns`, tối đa 1 lần/user/phiên/ngày và không vượt quota (atomic ở Postgres).
- **Seed mặc định theo thể lệ**: sáng `10:00–11:00` · 50 voucher · từ 100 Điểm Xanh · 1 lượt; chiều `15:00–16:00` · 50 voucher · trên 200 Điểm Xanh · 2 lượt.

### API gameplay mới

| Nhóm | Endpoint | Mô tả |
|---|---|---|
| User | `GET /v1/wheel` | Cấu hình 12 ô + tồn kho vé còn lại |
| User | `GET /v1/happy-hours` | Phiên hôm nay + `greenPoints`, `availableTurns`, trạng thái `open/upcoming/ended/sold_out/claimed/disabled` |
| User | `POST /v1/happy-hours/:sessionId/claim` | Săn voucher; trả `claim.code`, `remainingTurns`, `greenPoints` |
| User | `GET /v1/gifts` | Quà của tôi: vé vòng quay + voucher Happy Hour + lịch sử lời chúc |
| Admin | `GET/PATCH /api/admin/wheel`, `PATCH /api/admin/wheel/slots/:position` | Xem/sửa cấu hình 12 ô vòng quay |
| Admin | `GET/POST /api/admin/happy-hours`, `PATCH/DELETE /api/admin/happy-hours/:sessionId` | CRUD phiên Happy Hour (DELETE = tắt phiên) |
| Admin | `POST/GET /api/admin/happy-hours/codes` | Nhập/xem kho mã voucher Happy Hour (để trống sessionId = mã chung; hết mã sẽ tự sinh theo `code_prefix`) |
| Admin | `GET /api/admin/users/:userId/gifts` | Quà của từng user (vé + Happy Hour + lời chúc) |
| Admin | `PATCH /api/admin/gifts/:claimId` | Đánh dấu voucher Happy Hour `used` / `revoked` |

### Ảnh minh hoạ gameplay mới

![Vòng quay 12 ô và tab Happy Hour trên /wheel](docs/screenshots/wheel-gameplay.png)

### Admin setup Happy Hour

Vào `/admin` → tab **Happy Hour**: tạo phiên (giờ, quota, điểm tối thiểu, costTurns), bật/tắt, sửa quota, nhập kho mã voucher. Tab **Vòng quay & kho vé** hiển thị 12 ô và tồn kho vé Concert; nạp mã vé thật theo thành phố bằng `npm run codes:import -- concert_ticket:hn <file>` / `concert_ticket:hcm <file>`. Tab **Quà theo user** chọn user để xem và đánh dấu voucher đã dùng/huỷ.

### Breaking change

`POST /v1/spin` không còn trả `voucher_50k`, `voucher_100k`, `voucher_be_50k` nữa (chỉ `concert_ticket` hoặc `try_again`); response có thêm `gift.slotPosition`, `gift.blessing`, `gift.source`. Trigger/deeplink/entry cũ không đổi; `GET /v1/session` và `GET /v1/users/:id` có thêm `greenPoints`.

## 4. API cho Loyalty Green (server → server)

Base URL production: `https://moneyhunter.nexlogvn.tech` (đặt qua `PUBLIC_BASE_URL`).

### 4.1 Xác thực đối tác (đã chốt: giữ Partner API Key)

```http
Authorization: Bearer <PARTNER_API_KEY>
```

- Đây là chuẩn chính cho `POST /v1/trigger` và `POST /v1/session/deeplink`. **Không dùng HMAC ở giai đoạn này.**
- Giữ tương thích cũ: `X-Client-Id: mygreen` + `X-Api-Key: <MYGREEN_API_KEY>` vẫn được chấp nhận.
- Thiếu/sai key → `401`. Key chỉ để phía server Loyalty Green, không nhúng vào app/WebView.

### 4.2 `POST /v1/trigger` — ghi nhận donate, cộng đúng 01 lượt

```bash
export BASE=https://moneyhunter.nexlogvn.tech
curl -s $BASE/v1/trigger \
  -H "Authorization: Bearer $PARTNER_API_KEY" -H "Content-Type: application/json" \
  -d '{"userId":"USR_001","amount":1,"source":"loyalty-green","donate_points":500,"request_id":"donate-20261127-000001"}'
```

```json
{"success":true,"userId":"USR_001","added":1,"availableTurns":3,"totalEarned":3,
 "idempotent":false,"request_id":"donate-20261127-000001","donate_points":500}
```

Retry y hệt (mạng chập, timeout, gọi lại):

```json
{"success":true,"userId":"USR_001","added":1,"availableTurns":3,"totalEarned":3,
 "idempotent":true,"request_id":"donate-20261127-000001","donate_points":500}
```

Quy tắc:

- **Bắt buộc `request_id`** (hoặc header `Idempotency-Key`): thiếu → `400 request_id_required`, không cộng lượt. Mỗi giao dịch **luôn cộng đúng 1 lượt**, `amount` bị bỏ qua (trước đây request không có `request_id` cộng theo `amount` tuỳ ý).
- Ngoài thời gian chương trình (05/12/2026 00:00 – 20/12/2026 23:59 giờ VN) → `403 program_not_started` / `403 program_ended`, không cộng lượt.
- Có `request_id` / `donate_points` / `source: "loyalty-green"` ⇒ là giao dịch donate ⇒ **luôn cộng đúng 1 lượt**, kể cả khi client gửi `amount: 99`. `donate_points` lưu để đối soát và **bắt buộc ≥ 100** (mặc định, đổi bằng env `MIN_DONATE_POINTS`): dưới mức → `400 below_min_donate_points`, thiếu → `400 donate_points_required`, không cộng lượt, không ghi sổ.
- Phạm vi duy nhất của `request_id`: theo từng đối tác (`partnerId + request_id`). Dùng lại `request_id` cho user/amount khác → `409 Idempotency-Key already used for another request`.
- Vẫn nhận `Idempotency-Key` qua header (tương đương `request_id` trong body).
- User chưa tồn tại → tự tạo. Thiếu `userId` → `400 userId required`.

### 4.3 `POST /v1/session/deeplink` — cấp deeplink (API mới)

```bash
curl -s $BASE/v1/session/deeplink \
  -H "Authorization: Bearer $PARTNER_API_KEY" -H "Content-Type: application/json" \
  -d '{"account_id":"USR_001"}'
```

```json
{"success":true,"deeplink":"https://moneyhunter.nexlogvn.tech/entry?token=<token-ngẫu-nhiên>","expires_in":300}
```

- Token: 32 byte ngẫu nhiên mật mã (base64url), server **chỉ lưu SHA-256 hash** kèm `expires_at` (+ `used_at`, `revoked_at`), gắn `account_id`, hạn **300 giây**, **dùng đúng 1 lần**.
- Deeplink được dựng từ `PUBLIC_BASE_URL` (không có biến này thì suy ra từ host/proto của request).
- Thiếu `account_id` → `400 account_id required`. Chưa có tài khoản → tự tạo (0 lượt).

### 4.4 `GET /entry?token=...` — Entry Gate (WebView mở)

```java
webView.loadUrl(deeplink); // Loyalty Green chỉ cần dòng này
```

- Token hợp lệ, chưa dùng, chưa hết hạn → **claim nguyên tử** (đánh dấu đã dùng; 2 request song song chỉ 1 thắng) → set cookie `mh_session` + `mh_uid` (**HttpOnly, SameSite=Lax, Secure khi HTTPS, Max-Age 86400**) → **HTTP 302 → /wheel**.
- Token sai / đã dùng / hết hạn / đã thu hồi → **cùng một lỗi chung** `401 {"error":"invalid or expired token"}` (trình duyệt nhận trang lỗi 401 thân thiện của game) — không lộ lý do chi tiết, không lộ thông tin tài khoản.
- Sau bước này Loyalty Green **không cần** gọi API đăng nhập nào khác; WebView tự gửi cookie cho `/wheel` và `/v1/spin`.

### 4.5 `GET /wheel` và `POST /v1/spin` — giữ nguyên

```bash
curl -s -b jar.txt $BASE/wheel                    # có cookie phiên → 200 HTML vòng quay
curl -s -b jar.txt $BASE/v1/spin -H "Content-Type: application/json" -d '{"userId":"USR_001"}'
# 200 {"spinId":"...","remaining":2,"gift":{"label":"...","code":"MG-...","expiresAt":"..."}}
# 409 {"error":"no turns left"} khi hết lượt
```

Chi tiết đầy đủ mọi endpoint (gồm luồng cũ, quản lý, demo points): xem [`docs/API.md`](docs/API.md).

---

## 5. Biến môi trường

Sao chép `.env.example` → `.env` (`.env` đã được gitignore). **Không commit secret thật.**

| Biến | Bắt buộc | Mặc định / ví dụ | Ý nghĩa |
|---|---|---|---|
| `PORT` | – | `8787` | Cổng HTTP |
| `DATABASE_URL` | Production | `postgres://...` | Có → dùng PostgreSQL; trống → in-memory (dev) |
| `JWT_SECRET` | Production | — | Khoá ký JWT phiên game (luồng cũ + phiên sau entry) |
| `PARTNER_API_KEY` | Đối tác | — | Khoá Loyalty Green: `Authorization: Bearer <...>` cho trigger/deeplink |
| `MYGREEN_API_KEY` | – | — | Khoá legacy cho header `X-Client-Id/X-Api-Key` (tương thích cũ) |
| `ADMIN_USERNAME` | – | `admin` | Tên đăng nhập trang quản trị |
| `ADMIN_PASSWORD` | Admin | — | Mật khẩu admin — **chỉ đặt qua env/secret manager, không ghi vào code/docs** |
| `ADMIN_SESSION_SECRET` | – | dùng `JWT_SECRET` | Khoá ký cookie phiên admin (nên đặt riêng ở production) |
| `PUBLIC_BASE_URL` | Deeplink prod | `https://moneyhunter.nexlogvn.tech` | Base URL công khai để dựng deeplink |
| `PRIZE_CODE_MODE` | – | `generate` / `pool` | `pool` = phát mã thật đã import; `generate` = sinh mã (dev) |
| `MIN_DONATE_POINTS` | – | `100` | Số Điểm Xanh tối thiểu của một giao dịch donate để được cộng 1 lượt |
| `PROGRAM_START` / `PROGRAM_END` | – | `2026-12-05T00:00:00+07:00` / `2026-12-20T23:59:59+07:00` | Thời gian chương trình. Ngoài khung: không quay (`403`), trigger không cộng lượt (`403`). Luôn áp dụng ở production |
| `PROGRAM_ENFORCE` | – | trống | Đặt `1` để áp dụng khung giờ khi chạy dev/test (mặc định dev không chặn, để thử game trước ngày mở) |
| `HAPPY_HOUR_ENABLED` | – | trống (= tắt) | Happy Hour đã tắt hẳn: API danh sách/claim trả `410 happy_hour_disabled`. Đặt `1` mới bật lại |

**Production (`NODE_ENV=production`) không khởi động** nếu thiếu hoặc còn giá trị mẫu (`change-me…`, `mygreen_api_key_test`…) ở: `DATABASE_URL`, `JWT_SECRET` (≥ 32 ký tự), `PARTNER_API_KEY` (≥ 24), `ADMIN_PASSWORD` (≥ 12), hoặc `PRIZE_CODE_MODE` khác `pool`. Log in rõ từng mục còn thiếu. Ở production không còn key/secret mặc định nằm trong source; `/token-demo` và `/demo` trả 404.
| `MYGREEN_DONATE_URL` | Nên có | deeplink do My Green cấp | Nút **"Đóng góp ngay"** (hộp *Nhận thêm lượt quay*) mở thẳng màn **Dự án Quỹ cộng đồng** của My Green. Trống → dùng `MYGREEN_URL`, cũng trống → hiện lời nhắc |
| `MYGREEN_URL` | – | deeplink trang chủ My Green | Nút **"Thực hiện giao dịch"** và dự phòng cho nút đóng góp |

---

## 6. Tương thích luồng cũ

Trong giai đoạn chuyển đổi, các đường cũ vẫn chạy song song:

- `GET /entry?userId=<id>&token=<JWT>` (JWT ký bằng `JWT_SECRET`) → vẫn set cookie + 302 → `/wheel`; gọi kiểu API (không phải trình duyệt) vẫn trả JSON `valid`.
- **Đã bỏ (03/12/2026):** `POST /v1/trigger` không có `request_id` (luồng nút bấm My Green cũ, cộng theo `amount`) nay bị từ chối `400 request_id_required`. Header `X-Client-Id/X-Api-Key` vẫn dùng được để xác thực, nhưng request phải theo chuẩn donate (`request_id` + `donate_points ≥ 100`).
- `/token-demo`, `/demo`, demo points: chỉ phục vụ demo/dev, **tắt hoặc khoá ở production**.

Khi Loyalty Green đã chuyển hẳn sang trigger + deeplink, có thể lên kế hoạch tắt dần link JWT cũ (tiêu chí: không còn traffic `/entry?userId=&token=` trong log một chu kỳ đối soát).

---

## 7. Bảng mã lỗi

| HTTP | Lỗi (`error`) | Khi nào | Cách xử lý phía Loyalty Green |
|---|---|---|---|
| 400 | `userId required` / `account_id required` | Thiếu mã người dùng | Kiểm tra payload, không retry mù |
| 400 | `amount must be positive integer` | `amount` sai (luồng cũ) | Sửa request |
| 400 | `donate_points must be non-negative integer` (`code: invalid_donate_points`) | `donate_points` âm/không phải số | Sửa request |
| 400 | `donate_points must be at least 100` (`code: below_min_donate_points`, kèm `min_donate_points`) | Giao dịch donate dưới mức tối thiểu | Không cộng lượt; chỉ gọi trigger khi khách đóng góp đủ 100 Điểm Xanh |
| 400 | `donate_points required for donate transaction` (`code: donate_points_required`) | Giao dịch donate thiếu `donate_points` | Gửi kèm số điểm đã đóng góp |
| 401 | `missing partner credentials...` / `bad apiKey` | Thiếu/sai Partner API Key | Kiểm tra `PARTNER_API_KEY` hai phía |
| 401 | `invalid or expired token` | Deeplink token sai/đã dùng/hết hạn/thu hồi (gộp chung, cố ý không chi tiết) | Xin deeplink mới rồi mở lại |
| 401 | `missing userId or token` / `expired` / `bad signature` | Luồng entry JWT cũ | Tạo lại link/token |
| 401 | `admin authentication required` / `invalid credentials` | Chưa đăng nhập admin / sai mật khẩu | Đăng nhập lại tại `/login` |
| 404 | `user not found` | Spin cho user chưa tồn tại | Trigger trước |
| 409 | `no turns left` | Hết lượt quay | Donate/trigger thêm để có lượt |
| 409 | `Idempotency-Key already used for another request` | `request_id` đã dùng cho user/amount khác | Dùng `request_id` mới cho giao dịch mới |
| 429 | `too many attempts, try again later` | Đăng nhập admin sai ≥5 lần | Đợi 15 phút |
| 503 | `ADMIN_PASSWORD not configured` / lỗi DB | Server chưa cấu hình / DB tạm lỗi | Vận hành kiểm tra env/DB; đối tác retry có `request_id` cũ (an toàn nhờ idempotency) |

---

## 8. Bảo mật

- **Partner key**: chỉ ở server Loyalty Green ↔ Money Hunter; xoay vòng bằng cách đổi `PARTNER_API_KEY` hai phía (giữ `MYGREEN_API_KEY` legacy trong thời gian chuyển đổi nếu cần).
- **Deeplink token**: 32 byte ngẫu nhiên, **lưu hash SHA-256**, hạn 300s, dùng 1 lần (claim bằng `UPDATE ... WHERE used_at IS NULL AND expires_at > now()` nên song song không dùng trùng được), gắn `account_id`. Server **không log token thô**; trang admin chỉ thấy 6 ký tự cuối của hash.
- **Session cookie** (`mh_session`): HttpOnly (JS không đọc được), SameSite=Lax (phù hợp WebView điều hướng top-level), Secure khi HTTPS (tự bỏ qua trên localhost HTTP để dev), Max-Age 86400. Token không còn nằm trên URL sau redirect `/wheel`.
- **Admin**: mật khẩu chỉ qua env, so sánh timing-safe qua hash, cookie HttpOnly ký HMAC, rate-limit 5 lần/15 phút, `noindex`, `X-Frame-Options: DENY` ở trang login. Playground không lộ partner key ra trình duyệt.
- **Sổ lượt append-only** (Postgres): trigger chặn UPDATE/DELETE trên `turn_ledger`; đối soát bằng `npm run reconcile`.

## 9. Kiểm thử

```bash
npm test          # API + in-memory: trigger/deeplink/entry/admin/spin/luồng cũ (50 test)
npm run test:pg   # chỉ khi có Postgres test: docker compose up -d db trước (cần TEST_DATABASE_URL, DB phải kết thúc _test)
```

Đã bao phủ: cộng đúng 1 lượt bất kể `donate_points`; retry `request_id` không cộng lại; lưu `donate_points`+`request_id`; deeplink cần partner auth; token dùng 1 lần qua `/entry` (302 + cookie → `/wheel`), dùng lần 2 lỗi; token hết hạn lỗi; token gắn đúng tài khoản; admin sai mật khẩu bị từ chối, đúng env mới vào được, API admin chưa đăng nhập bị 401; regression spin/wheel/luồng cũ.

## 10. FAQ / Troubleshooting

- **Đăng nhập admin báo `ADMIN_PASSWORD not configured`?** Chưa đặt `ADMIN_PASSWORD` trong `.env` (local) hoặc secret của server. Đặt xong khởi động lại.
- **Trigger trả `idempotent: true` nhưng tôi tưởng cộng thêm?** Đó là retry cùng `request_id` — đúng thiết kế chống cộng trùng. Giao dịch donate mới phải có `request_id` mới.
- **Deeplink mở ra 401?** Token đã dùng, hết 300 giây, hoặc deeplink bị cắt thiếu khi truyền qua app. Xin deeplink mới ngay trước khi mở WebView.
- **`/wheel` bị chuyển về trang lỗi?** Chưa qua `/entry` (chưa có cookie) hoặc cookie bị WebView chặn third-party. Hãy mở deeplink ở top-level WebView (`loadUrl`), không nhúng trong iframe lạ.
- **Chạy local thấy dữ liệu mất khi restart?** Đang ở chế độ in-memory (không có `DATABASE_URL`). Dùng Postgres ở §2 nếu cần giữ dữ liệu.
- **Muốn xem user có bao nhiêu lượt/quà?** Đăng nhập `/admin` → tab Người dùng → Chi tiết; hoặc `GET /v1/users/<id>` bằng admin (cookie/JWT).

## 11. Triển khai (tóm tắt)

1. Đặt env production: `DATABASE_URL`, `JWT_SECRET` (**giá trị mới** để token cũ hết hiệu lực), `PARTNER_API_KEY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `PUBLIC_BASE_URL`, `PRIZE_CODE_MODE=pool` (bắt buộc). Thiếu là server không khởi động.
1b. `npm run migrate` (tới migration 010), rồi nạp mã vé thật theo thành phố: `npm run codes:import -- concert_ticket:hn ma-ha-noi.txt` (270 mã) và `npm run codes:import -- concert_ticket:hcm ma-hcm.txt` (130 mã).
1c. Gửi SMS mã vé: admin → tab **Vòng quay & kho vé** → *Tải CSV chưa gửi SMS* (`GET /api/admin/winners.csv?sms_status=pending`), gửi xong dán `gift_id` để đánh dấu (`POST /api/admin/winners/sms {giftIds, status: sent|failed|pending}`).
2. `npm run migrate` → chạy app bằng PM2 (`ecosystem.config.js`, cổng 8787) sau reverse proxy HTTPS (cookie Secure cần HTTPS).
3. Bàn giao cho Loyalty Green: base URL + `PARTNER_API_KEY` (kênh bí mật), hướng dẫn §4. Kiểm tra `/healthz`, smoke trigger + deeplink + entry như Playground §3.3.

Tài liệu liên quan: [`docs/HUONG-DAN-SU-DUNG.md`](docs/HUONG-DAN-SU-DUNG.md) (hướng dẫn sử dụng kèm ảnh chụp từng giao diện & nút bấm) · [`docs/TONG-KET-API.md`](docs/TONG-KET-API.md) (bảng tổng kết toàn bộ API) · [`docs/API.md`](docs/API.md) (chi tiết từng endpoint) · `docs/DEPLOY.md` · `docs/DATABASE-PLAN.md`.
