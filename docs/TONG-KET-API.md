# Money Hunter × Loyalty Green — Tổng kết API (toàn bộ endpoint)

> Đây là **bảng tổng kết duy nhất** cho toàn bộ HTTP endpoint trong repo. Chi tiết từng endpoint (curl, ví dụ payload đầy đủ, ghi chú vận hành): [`API.md`](API.md). Hướng dẫn sử dụng kèm ảnh: [`HUONG-DAN-SU-DUNG.md`](HUONG-DAN-SU-DUNG.md). Tổng quan tích hợp: [`../README.md`](../README.md).
>
> Nguồn chân lý: `lib/router.js` (37 route). Base URL production: đặt qua `PUBLIC_BASE_URL` (ví dụ `https://moneyhunter.nexlogvn.tech`). Local: `http://localhost:8787`.

## 1. Mô hình xác thực

| Loại | Cách truyền | Dùng cho |
| --- | --- | --- |
| **Partner API Key** (chuẩn Loyalty Green) | Header `Authorization: Bearer <PARTNER_API_KEY>` | `POST /v1/trigger`, `POST /v1/session/deeplink` (server → server) |
| **Partner legacy** | Header `X-Client-Id: mygreen` + `X-Api-Key: <MYGREEN_API_KEY>` | Trigger luồng cũ (tương thích chuyển đổi) |
| **Deeplink token** | Query `GET /entry?token=<token>` (dùng 1 lần, hạn 300s, chỉ lưu hash SHA-256) | WebView mở game |
| **Session cookie** | Cookie `mh_session` + `mh_uid` (HttpOnly, máy chủ set tại `/entry`) | `GET /wheel`, `GET /v1/wheel`, `GET /v1/session`, `POST /v1/spin`, `GET /v1/happy-hours`, `POST /v1/happy-hours/:id/claim`, `GET /v1/gifts`, `POST /logout`, demo points |
| **Admin cookie** | Cookie `mh_admin` (HttpOnly, set tại `POST /admin/login`, hạn 8h, + `Secure` khi HTTPS) | `/api/admin/*`, `/v1/users*`, `/v1/prizes`, `/admin/me` |
| **Admin JWT (fallback)** | Header `Authorization: Bearer <JWT scope=admin>` | API quản lý qua curl/test (không qua trang Admin) |

Invariants: **Trigger và cấp deeplink là 2 API độc lập**. Token deeplink: 32 byte ngẫu nhiên, chỉ lưu hash, **300 giây, dùng đúng 1 lần**, gắn `account_id`; claim là nguyên tử (song song chỉ 1 request thắng). WebView tự theo `302`; đối tác **không** tự set session.

## 2. Sơ đồ luồng

```mermaid
sequenceDiagram
    autonumber
    participant LG as Loyalty Green (server)
    participant MH as Money Hunter API
    participant WV as WebView
    participant W as /wheel
    LG->>MH: POST /v1/trigger {userId, donate_points, request_id}
    Note over MH: Cộng ĐÚNG 01 lượt · request_id = khoá idempotency
    MH-->>LG: {success, added:1, idempotent:false}
    LG->>MH: POST /v1/session/deeplink {account_id}
    MH-->>LG: {success, deeplink, expires_in:300}
    LG->>WV: loadUrl(deeplink)
    WV->>MH: GET /entry?token=...
    MH-->>WV: Set-Cookie mh_session (HttpOnly) + 302 /wheel
    WV->>W: GET /wheel (cookie)
    W->>MH: GET /v1/wheel · /v1/session · /v1/happy-hours · /v1/gifts
    W->>MH: POST /v1/spin · POST /v1/happy-hours/:id/claim
    Note over MH: Spin chỉ còn concert_ticket / try_again
```

Luồng gameplay:

```mermaid
flowchart LR
    A["GET /v1/wheel<br/>12 ô + tồn kho vé"] --> B["POST /v1/spin<br/>trừ 1 lượt"]
    B --> C{"Ô đích"}
    C -->|Ô vé còn kho/mã| D["concert_ticket<br/>+ code thật"]
    C -->|Ô vé hết kho / ô chúc| E["try_again<br/>+ lời chúc"]
    F["GET /v1/happy-hours<br/>open/upcoming/ended<br/>sold_out/claimed/disabled"] --> G["POST /v1/happy-hours/:id/claim<br/>đủ điểm + đủ lượt + còn quota"]
    G --> H["Voucher + code<br/>trừ đúng costTurns"]
    D --> I["GET /v1/gifts"]
    E --> I
    H --> I
```

## 3. Bảng tổng kết toàn bộ endpoint (37 endpoint)

Đếm theo route khai báo trong mảng `routes` của `lib/router.js` (37 route đã đăng ký). Nhóm: Hệ thống/Trang (9) · Đối tác + Phiên người chơi (6) · Gameplay người dùng (5) · Quản lý user (4) · Admin API (13). Trang HTML (`GET /admin`, `GET /login`, `GET /wheel`) được tính vì có logic xác thực/redirect riêng. Các route demo (`/v1/demo/*`), `GET /demo`, `GET /` và `GET /asset/*` liệt kê riêng ở §3.6, không tính vào 37 endpoint chính.

### 3.1 Hệ thống & trang

| # | Method | Path | Auth | Mục đích | Request chính | Response chính | Lỗi chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | GET | `/healthz` | Không | Kiểm tra sống + ping DB | — | `200 {ok, service, time}` | `503 {ok:false}` khi DB lỗi (Postgres) |
| 2 | GET | `/token-demo` | Không (cần tắt ở production) | Lấy JWT admin demo cho trang demo local | — | `200 {token}` | — |
| 3 | GET | `/entry` | Deeplink token (query) hoặc JWT cũ | Entry Gate: xác thực token, set cookie phiên, vào game | Query `token` (deeplink/JWT cũ) ± `userId` / `account_id` | Browser: `Set-Cookie` + `302 → /wheel`; API (`Accept:` không chứa `text/html`): `200 {valid, userId, availableTurns, gifts}`; có cookie sẵn + không query → `302 /wheel` | `401 invalid or expired token` (deeplink: gộp mọi lý do) · `401 missing userId or token` · JWT cũ: lỗi từ `verify` |
| 4 | GET | `/wheel` | Session cookie | Trang game vòng quay | Cookie `mh_session` (+`mh_uid`) | `200` HTML khi cookie hợp lệ | Không cookie → `302 /entry`; cookie sai/hết hạn → xoá cookie + `302 /entry` |
| 5 | GET | `/admin` | Không (kiểm tra khi gọi API) | Trang quản trị (SPA) | — | `200` HTML (`no-store`, `X-Frame-Options: DENY`) | — |
| 6 | GET | `/login` | Không | Trang đăng nhập Admin | — | `200` HTML; đã đăng nhập → `302 /admin` | — |
| 7 | POST | `/admin/login` | Không | Đăng nhập admin, set cookie `mh_admin` | JSON `{username, password}` | `200 {ok:true}` + `Set-Cookie mh_admin` (8h) | `401 invalid credentials` · `429 too many attempts, try again later` (≥5 lần sai/IP) · `503 ADMIN_PASSWORD not configured` |
| 8 | POST | `/admin/logout` | Không (xoá cookie) | Đăng xuất admin | — | `200 {ok:true}` + xoá cookie (`Max-Age=0`) | — |
| 9 | GET | `/admin/me` | Admin cookie hoặc Admin JWT | Kiểm tra phiên admin hiện tại | Cookie/JWT | `200 {ok, username}` | `401 admin authentication required` |

### 3.2 Đối tác (server → server) + phiên người chơi

| # | Method | Path | Auth | Mục đích | Request chính | Response chính | Lỗi chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | POST | `/v1/auth/verify` | Token bất kỳ (body/Bearer/cookie) | Kiểm tra token JWT hợp lệ | `{token}` | `200 {valid:true, userId}` | `401 {valid:false, error}` |
| 11 | POST | `/v1/trigger` | Partner API Key hoặc legacy | Cộng lượt sau donate: luồng donate (có `request_id`/`donate_points`/`source:loyalty-green`) luôn **+1**; luồng cũ cộng theo `amount` | JSON `{userId, donate_points, request_id, source, amount?}` (hoặc header `Idempotency-Key`) | `200 {success, userId, added, availableTurns, totalEarned, idempotent, request_id, donate_points}` | `401` thiếu/sai key · `400 userId required` · `400 amount…` / `400 donate_points…` · `409 Idempotency-Key already used for another request` |
| 12 | POST | `/v1/session/deeplink` | Partner API Key | Cấp deeplink dùng 1 lần (hạn 300s) | JSON `{account_id}` (chấp nhận `accountId`/`userId`) | `200 {success, deeplink, expires_in:300}` | `400 account_id required` · `401` partner key |
| 13 | GET | `/v1/session` | Session cookie | Trạng thái phiên hiện tại | Cookie | `200 {userId, availableTurns, gifts, greenPoints}` | `401 missing session cookie` · `401` lỗi verify · `404 user not found` |
| 14 | POST | `/v1/spin` | Session cookie (ưu tiên) / Bearer / body token | Quay 1 lượt, nhận vé hoặc lời chúc | JSON `{userId?}` (mặc định lấy từ cookie) | `200 {spinId, userId, remaining, gift{giftId, prizeId, label, code, expiresAt, grantedAt, slotPosition, blessing, source}}` | `401` token/session · `400 userId required` · `404 user not found` · `409 no turns left` |
| 15 | POST | `/logout` | Session cookie | Xoá cookie phiên người chơi | — | `200 {ok:true}` + xoá cookie | — |

### 3.3 Gameplay người dùng (cookie phiên)

| # | Method | Path | Auth | Mục đích | Request chính | Response chính | Lỗi chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | GET | `/v1/wheel` | Session cookie | Cấu hình vòng 12 ô + tồn kho vé | Cookie | `200 {slots[12], ticketStock{total, used, remaining}}` | `401 missing session cookie` |
| 17 | GET | `/v1/happy-hours` | Session cookie | Danh sách phiên hôm nay + số dư của user | Cookie | `200 {userId, availableTurns, greenPoints, date, now, sessions[]}` (`status`: `open/upcoming/ended/sold_out/claimed/disabled`) | `401 missing session cookie` · `404 user not found` |
| 18 | POST | `/v1/happy-hours/:sessionId/claim` | Session cookie (hoặc admin) | Săn voucher Happy Hour (trừ đúng `costTurns`) | Path `sessionId`; JSON `{userId?}` | `200 {success, claim{..., code}, remainingTurns, greenPoints}` | `401` session · `400 userId required` · `403 not_enough_points` · `409 not_open/ended/session_disabled/sold_out/already_claimed/not_enough_turns` |
| 19 | GET | `/v1/gifts` | Session cookie | Quà của tôi: vé vòng quay + voucher Happy Hour + lời chúc | Cookie | `200 {userId, availableTurns, gifts[], happyHour[], blessings[]}` | `401 missing session cookie` · `404 user not found` |
| 20 | GET | `/v1/prizes` | Admin | Danh sách giải thưởng + kho | Cookie/JWT admin | `200 {prizes[]}` | `401 admin authentication required` |

### 3.4 Quản lý user bằng Admin JWT/cookie (quản lý)

| # | Method | Path | Auth | Mục đích | Request chính | Response chính | Lỗi chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 21 | GET | `/v1/users` | Admin | Liệt kê mọi user (tóm tắt) | — | `200 {users[]}` (kèm `userSummary`) | `401 admin authentication required` |
| 22 | GET | `/v1/users/:userId` | Admin | Chi tiết 1 user (lượt, quà, lịch sử, Điểm Xanh) | Path `userId` | `200 {userSummary, gifts, history, greenPoints}` | `401` admin · `404 user not found` |
| 23 | PATCH | `/v1/users/:userId/turns` | Admin | Cộng/trừ lượt thủ công | JSON `{delta}` (nguyên ≠ 0) | `200` trạng thái mới (có `availableTurns`) | `401` admin · `400` delta/lỗi store |
| 24 | DELETE | `/v1/users/:userId` | Admin | Xoá user (chỉ demo in-memory) | Path `userId` | `200 {deleted, note}` | `401` admin |

### 3.5 Admin (cookie `mh_admin` hoặc JWT admin)

| # | Method | Path | Auth | Mục đích | Request chính | Response chính | Lỗi chính |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 25 | GET | `/api/admin/overview` | Admin | Tổng quan: users, ledger, tokens (đã che), prizes, stats | — | `200 {users, prizes, ledger, tokens, stats{totalUsers, totalTurnsAvailable, totalSpent, totalGifts, totalDonatePoints, totalTriggers}}` | `401 admin authentication required` |
| 26 | POST | `/api/admin/playground/trigger` | Admin cookie | Proxy server-side gọi trigger (không lộ partner key) | JSON `{userId, donate_points, request_id, source?}` | `200 {success, added, idempotent,...}` | `401` admin · `400`/`409` từ store trigger |
| 27 | POST | `/api/admin/playground/deeplink` | Admin cookie | Proxy server-side cấp deeplink | JSON `{account_id}` | `200 {success, deeplink, expires_in:300}` | `401` admin |
| 28 | GET | `/api/admin/wheel` | Admin | Xem cấu hình 12 ô + kho vé | — | `200 {slots[12], ticketStock{...}}` | `401` admin |
| 29 | PATCH | `/api/admin/wheel/slots/:position` | Admin | Sửa 1 ô vòng quay | Path `position` (0–11); JSON `{kind?, label?, blessingId?, weight?}` | `200` ô đã cập nhật | `401` admin · `400` validate/store |
| 30 | GET | `/api/admin/happy-hours` | Admin | Liệt kê mọi phiên (kèm thống kê hôm nay) | — | `200 {sessions[]}` (`claimedToday`, `remainingToday`, `status`) | `401` admin |
| 31 | POST | `/api/admin/happy-hours` | Admin | Tạo phiên mới | JSON `{sessionId, name, startTime, endTime, quota, minGreenPoints, costTurns, voucherLabel, voucherAmount}` | `201` phiên đã tạo | `401` admin · `400` validate/sessionId |
| 32 | PATCH | `/api/admin/happy-hours/:sessionId` | Admin | Sửa phiên (vd `quota`, `active`, giờ, điểm, cost) | Path `sessionId`; JSON các trường cần đổi | `200` phiên đã cập nhật | `401` admin · `400`/`404` store |
| 33 | DELETE | `/api/admin/happy-hours/:sessionId` | Admin | Tắt phiên (status/active off) | Path `sessionId` | `200` phiên đã tắt | `401` admin · lỗi store |
| 34 | POST | `/api/admin/happy-hours/codes` | Admin | Nhập kho mã voucher (theo phiên hoặc chung) | JSON `{sessionId?, codes[]}` hoặc `{sessionId?, codesText}` (tách bằng xuống dòng/phẩy) | `200 {inserted/input/skipped...}` (theo store) | `401` admin · `400` khi trống mã |
| 35 | GET | `/api/admin/happy-hours/codes` | Admin | Xem counts kho mã | Query `?sessionId=` (trống = mã chung) | `200` thống kê `{bySession, ...}` | `401` admin |
| 36 | GET | `/api/admin/users/:userId/gifts` | Admin | Quà của từng user cho Admin | Path `userId` | `200 {userId, availableTurns, gifts[], happyHour[], blessings[]}` | `401` admin · `404 user not found` |
| 37 | PATCH | `/api/admin/gifts/:claimId` | Admin | Đổi trạng thái voucher Happy Hour | Path `claimId`; JSON `{status: "used" \| "revoked" \| "granted"}` | `200` claim đã cập nhật | `401` admin · `400 status required` / trạng thái không hợp lệ |

### 3.6 Demo local (không tính vào 37 endpoint API production — chỉ dev)

Ngoài 37 route trên, `lib/router.js` đăng ký các route demo phục vụ môi trường local/demo (không dùng ở production):

| Method | Path | Auth | Mục đích | Ghi chú |
| --- | --- | --- | --- | --- |
| GET | `/v1/demo/points` | Session cookie | Số Điểm Xanh giả lập của user trong cookie | Production trả `404` (điểm thật do My Green quản lý) |
| POST | `/v1/demo/contribute` | Session cookie | Đóng góp điểm giả lập nhận lượt | JSON `{points}` nguyên ≥ 100; production trả `404` |
| GET | `/demo` | Không | Trang demo cũ tương thích | Giữ để minh hoạ luồng cũ; còn các static asset dưới `/asset/*` |

> `GET /token-demo` (mục #2) phục vụ demo trang cũ và cũng cần tắt/khoá ở production.

## 4. Chi tiết nhanh theo nhóm

### 4.1 Trigger — cộng đúng 01 lượt

- Luồng donate: có bất kỳ dấu hiệu nào trong `request_id`/`requestId`/header `Idempotency-Key`/`donate_points`/`donatePoints`/`source: "loyalty-green"` → **`added` luôn bằng 1**, bất kể `amount` gửi kèm. `donate_points` chỉ lưu để đối soát.
- Luồng cũ (không có các dấu hiệu trên): cộng theo `amount` (mặc định 1); `amount` phải nguyên dương.
- Idempotency phạm vi `partnerId + request_id`: retry cùng `request_id` trả kết quả cũ với `idempotent: true`, **không tạo dòng ledger mới**. Dùng lại `request_id` cho user/amount khác → `409`.
- Response: `{success:true, userId, added, availableTurns, totalEarned, idempotent, request_id, donate_points}`.

### 4.2 Deeplink + Entry

- `POST /v1/session/deeplink` cần Partner Key (server → server, **không nhúng vào app/WebView**). Tự tạo user nếu chưa tồn tại (0 lượt).
- Deeplink = `${PUBLIC_BASE_URL}/entry?token=...`; không có biến này thì suy ra từ `Host`/`X-Forwarded-Proto` của request.
- `GET /entry` nhận diện browser qua `Accept: text/html`: browser nhận `Set-Cookie` + `302 /wheel` (URL sạch, không còn token); client API nhận JSON + cookie. Token đã dùng/hết hạn/bị thu hồi/sai đều trả **cùng một lỗi** `invalid or expired token`.

### 4.3 Spin

- Nhận diện user: ưu tiên **cookie phiên**; có fallback Bearer/body cho curl/test. Nếu cookie có `mh_uid` thì `userId` trong body (khi không có `Authorization`) buộc phải khớp cookie/token.
- Thành công: `{spinId, userId, remaining, gift}` với `gift.prizeId` ∈ {`concert_ticket`, `try_again`}. Vé thật chỉ phát khi còn **số cặp vé** (`stockTotal`) và còn **mã vé thật** trong kho; hết thì ô vé **tự thành lời chúc**. Vé vẫn bị giới hạn `max_per_user` của prize `concert_ticket`.
- Hết lượt → `409 no turns left`; chưa có phiên → `401`; user không tồn tại → `404`.

### 4.4 Happy Hour

- **Seed mặc định**: `hh_morning` 10:00–11:00 · quota 50/ngày · từ 100 Điểm Xanh · 1 lượt; `hh_afternoon` 15:00–16:00 · quota 50/ngày · trên 200 Điểm Xanh · 2 lượt. Điểm Xanh của user = tổng `donate_points` qua trigger (+ demo points ở local).
- `GET /v1/happy-hours` trả `greenPoints` và `availableTurns` hiện tại cùng trạng thái từng phiên (giờ Việt Nam).
- Claim: kiểm tra cửa sổ giờ → phiên active → quota ngày → đã claim hôm nay chưa → đủ Điểm Xanh → đủ lượt để trừ đúng `costTurns`. Lấy mã theo thứ tự: **mã của đúng phiên → mã chung → tự sinh theo `code_prefix`** của phiên.
- Admin quản lý voucher đã claim bằng `PATCH /api/admin/gifts/:claimId` với `status` = `used` | `revoked` | `granted`.

## 5. Luồng người chơi trên `/v1/*`

```mermaid
flowchart TD
    A["WebView mở deeplink"] --> B["GET /entry?token=..."]
    B -->|hợp lệ| C["Set-Cookie mh_session + 302"]
    B -->|sai/hết hạn/đã dùng| Z["401 invalid or expired token"]
    C --> D["GET /wheel (HTML)"]
    D --> E["GET /v1/wheel"]
    D --> F["GET /v1/session"]
    D --> G["GET /v1/happy-hours"]
    D --> H["GET /v1/gifts"]
    F --> I{"Còn lượt?"}
    I -->|Có| J["POST /v1/spin"]
    I -->|Không| K["Đóng góp Điểm Xanh<br/>(host bridge) → trigger mới"]
    J --> L{"Trúng vé?"}
    L -->|Còn kho/mã| M["concert_ticket + code"]
    L -->|Hết kho/mã hoặc ô chúc| N["try_again + lời chúc"]
    G --> O["POST /v1/happy-hours/:id/claim<br/>nếu open + đủ điểm/lượt"]
```

## 6. Mã lỗi chung

| HTTP | `error` | Khi nào xuất hiện | Cách xử lý của client/đối tác |
| --- | --- | --- | --- |
| 400 | `userId required` / `account_id required` | Thiếu mã người dùng | Kiểm tra payload, không retry mù |
| 400 | `amount must be positive integer` | `amount` sai ở luồng trigger cũ | Sửa request |
| 400 | `donate_points must be non-negative integer` | `donate_points` âm/không phải số nguyên | Sửa request |
| 400 | (validate Happy Hour / sửa ô / `status required`) | Body thiếu hoặc sai trường | Sửa payload theo mô tả từng endpoint |
| 401 | `missing partner credentials...` / `bad apiKey` | Thiếu/sai Partner API Key | Kiểm tra key hai phía |
| 401 | `invalid or expired token` | Deeplink sai/đã dùng/hết hạn/thu hồi (gộp chung cố ý) | Xin deeplink mới rồi mở lại |
| 401 | `missing userId or token` / `expired` / `bad signature` | Entry JWT cũ | Tạo lại link/token |
| 401 | `missing session cookie` / lỗi `verify` token | Chưa vào qua Entry hoặc cookie hết hạn | Qua deeplink/Entry lại |
| 401 | `userId must match session cookie` / `userId not in token` | Spin/claim gửi `userId` không khớp cookie/token | Dùng đúng user trong phiên |
| 401 | `admin authentication required` / `invalid credentials` | Chưa đăng nhập admin / sai mật khẩu | Đăng nhập lại tại `/login` |
| 403 | `not_enough_points` | Claim Happy Hour thiếu Điểm Xanh | Đóng góp thêm Điểm Xanh |
| 404 | `user not found` | User chưa tồn tại (spin/gifts/admin) | Trigger/tạo user trước |
| 409 | `no turns left` | Spin khi hết lượt | Donate/trigger thêm |
| 409 | `Idempotency-Key already used for another request` | `request_id` đã dùng cho request khác | Giao dịch mới dùng `request_id` mới |
| 409 | `not_open` / `ended` / `session_disabled` / `sold_out` / `already_claimed` / `not_enough_turns` | Claim Happy Hour không hợp lệ ở thời điểm gọi | Kiểm tra lại `GET /v1/happy-hours` rồi quyết định |
| 429 | `too many attempts, try again later` | Login admin sai ≥5 lần/IP | Đợi 15 phút |
| 503 | `ADMIN_PASSWORD not configured` / lỗi DB (`service unavailable`) | Server chưa cấu hình / DB tạm lỗi | Vận hành kiểm tra env/DB; đối tác retry kèm cùng `request_id` (an toàn nhờ idempotency) |

## 7. Breaking change của spin

Kể từ gameplay 12 ô (`004_gameplay.sql`):

- `POST /v1/spin` **không còn trả** các prize voucher cũ `voucher_50k`, `voucher_100k`, `voucher_be_50k` tại spin nữa. Chỉ còn:
  - `concert_ticket` — trúng **01 cặp vé Concert Sao Nhập Ngũ 2026** (có `code` và `expiresAt` khi còn kho/mã thật);
  - `try_again` — **lời chúc** (`code`/`expiresAt` = `null`, không phải voucher).
- Response bổ sung các trường: `gift.slotPosition` (vị trí ô 0–11 trên vòng), `gift.blessing` (nội dung lời chúc ở kết quả lời chúc), `gift.source` (`"wheel"` cho quà từ vòng quay).
- Vòng quay gồm **12 ô: 2 ô vé + 10 ô lời chúc** (`wheel_slots`). Khi kho vé Concert hết số cặp hoặc hết mã vé thật, **ô vé tự động thành lời chúc khi quay** (client vẫn nhận được kết quả hợp lệ dạng lời chúc, không phải lỗi).
- Client cũ chỉ hiểu `voucher_50k/voucher_100k/voucher_be_50k` **phải cập nhật** để hiển thị đúng `concert_ticket`/`try_again`. Voucher tiền mặt/đối tác nay chỉ phát qua **Happy Hour**, không qua spin.
- **Không breaking**: Trigger/deeplink/entry không đổi hợp đồng. `GET /v1/session` và `GET /v1/users/:id` **bổ sung** trường `greenPoints` (cộng dồn Điểm Xanh của user).

## 8. Ghi chú nguồn

- Đếm endpoint theo mảng `routes` trong `lib/router.js`: **37 route đã đăng ký** được liệt kê ở §3.1–§3.5. Các route demo ở §3.6 (`/v1/demo/*`, `/demo`, `/`) và static `GET /asset/*` không tính vào 37 endpoint chính. `OPTIONS` (CORS preflight, 204) là hành vi hạ tầng, không tính là endpoint nghiệp vụ.
- Trang HTML và SPA dùng cùng origin: trình duyệt gửi cookie phiên/admin tự động (`credentials: same-origin`).
- Playlist tài liệu: hướng dẫn sử dụng kèm ảnh [`HUONG-DAN-SU-DUNG.md`](HUONG-DAN-SU-DUNG.md) · curl và ví dụ chi tiết [`API.md`](API.md) · cấu hình/biến môi trường/deploy [`../README.md`](../README.md), `DEPLOY.md`.
