# 🎡 Money Hunter — Wheel Provider (Bên thứ 3)

> Vòng quay thưởng **độc lập** do Provider vận hành. Đối tác (My Green / Green SM / be) chỉ gắn 1 nút
> trigger để cộng lượt quay theo `userId`; vòng quay + quà nằm hoàn toàn phía Provider.
> Live: https://moneyhunter.nexlogvn.tech · Repo: `anhluufromVietnam/moneyhunter`
> Auth: **Cookie HttpOnly + Secure** — token chỉ qua URL 1 lần lúc vào cửa, xong server set cookie rồi redirect về URL sạch `/wheel`.

[![Node 20+](https://img.shields.io/badge/node-20.12%2B-green)](https://nodejs.org) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-blue)](migrations/001_init.sql) [![Tests](https://img.shields.io/badge/tests-27%20API%20%2B%2027%20DB-brightgreen)](test/run.js)

**Mục lục nhanh:** [Cách chạy](#4-cách-chạy--test) · [Database](#database-postgresql) · [Seed user demo](#seed-20-user-demo) · [Dashboard admin](#dashboard-admin) · [API](#3-api-reference) · [Tích hợp đối tác](#hướng-dẫn-tích-hợp-cho-đối-tác)

---

## 🔗 Link mẫu vào vòng quay — COPY & DÁN

> **Đây là link duy nhất đối tác cần gắn vào app.** User bấm icon → trình duyệt mở link này →
> server verify 1 lần → set cookie HttpOnly → **302 về `/wheel` sạch URL** → ở lại màn quay.
> Token chỉ nằm trên URL lần đầu; sau đó trình duyệt tự gửi cookie, JS không thấy token.

**Link live (copy nguyên xi):**

```text
https://moneyhunter.nexlogvn.tech/entry?userId=USR_001&token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzY29wZSI6ImFkbWluIiwic3ViIjoiYWRtaW4iLCJpYXQiOjE3OTU0MzQ4ODMsImV4cCI6MTc5NTUyMTI4M30.cDamjW-ZBVm9HKOnsI2KQbus1NV7953IFf0SRLUBl9Y
```

**Tự tạo link cho userId khác** (chỉ thay `USR_001`):

```bash
TOKEN=$(curl -s https://moneyhunter.nexlogvn.tech/token-demo | node -e "const d=process.stdin;let t='';d.on('data',c=>t+=c);d.on('end',()=>console.log(JSON.parse(t).token))")
echo "https://moneyhunter.nexlogvn.tech/entry?userId=THAY_USERID_CUA_BAN&token=$TOKEN"
```

> Ngoài ra còn 3 link phụ: xem bảng link đầy đủ ở [§ Hướng dẫn tích hợp](#hướng-dẫn-tích-hợp-cho-đối-tác) bên dưới.

---

## 1. Bối cảnh & vấn đề <!-- xếp lên trên có thể, nhưng giữ nguyên để không mất link anchor -->

Flow cũ (dùng chung UI với My Green) chồng chéo trách nhiệm:

* Điểm xanh + quà + vòng quay đều nằm trong một app → khó bảo mật, khó mở rộng đối tác.
* User ấn vào icon là vào thẳng quay, không qua xác thực → dễ giả mạo lượt quay.
* Không có cách quản lý quà/lượt theo từng người.

**Giải pháp:** tách thành **Wheel Provider** độc lập:

| Bên | Việc |
|---|---|
| **Đối tác** (My Green, Green SM, be…) | Chỉ gọi `POST /v1/trigger {userId}` khi user bấm nút (đặt xe, giữ tiết kiệm, thanh toán). |
| **Provider** (repo này) | Sở hữu vòng quay, lượt quay, quà, xác thực token, quản lý theo `userId`. |
| **User** | Vào vòng quay qua deep link `?userId=&token=` 1 lần → cookie `mh_session` HttpOnly → ở lại `/wheel` sạch URL. |

---

## 2. Kiến trúc

```
┌──────────────┐   ① trigger (+lượt)    ┌───────────────────────┐
│ Partner App  │ ─────────────────────► │  Money Hunter Provider│
│ (My Green…)  │   X-Client-Id/Api-Key  │  Node 20 · PostgreSQL │
└──────────────┘                         │  https://moneyhunter. │
        │                              │  nexlogvn.tech        │
        │ ② /entry?userId=&token= (1 lần)│                       │
        └──────────────────────────────│─► verify → Set-Cookie │
                                        │  mh_session HttpOnly  │
                                        │  Secure + SameSite=Lax│
                                        │  302 → /wheel (URL sạch)│
                                        │                       │
                                        │  ③ POST /v1/spin      │
                                        │  (cookie tự gửi, JS   │
                                        │   không thấy token, chỉ│
                                        │   gửi userId)          │
                                        │  -1 lượt + ghi quà     │
                                        └───────────────────────┘
                                                │
                                        ④ GET/PATCH /v1/users/*
                                           (admin JWT, quản lý)
```

* **Trigger (+lượt):** tạo `userId` nếu chưa tồn tại, ghi sổ cái. Header tùy chọn `Idempotency-Key` chống cộng trùng.
* **Spin (−lượt + quà):** một transaction PostgreSQL: kiểm tra hạn mức, trừ kho, cấp mã, trừ lượt. Hết lượt → `409`. Quà được chọn đã hết kho hoặc khách chạm trần → `try_again`.
* **Entry gate + cookie:** `/entry?userId=&token=` thiếu 1 → `401` (browser → trang 401, API → JSON). Đủ → Set-cookie HttpOnly+Secure+SameSite=Lax rồi 302 về `/wheel`. Token không ở lại URL, JS không đọc được token, chỉ gọi `GET /v1/session` để hiển thị số lượt.
* **Quản lý:** admin JWT theo `userId`: xem summary, gifts, history, điều chỉnh lượt. `POST /logout` xóa cookie.

### Database (PostgreSQL)

Schema: [`migrations/001_init.sql`](migrations/001_init.sql). Lý do chọn và thiết kế: [`docs/DATABASE-PLAN.md`](docs/DATABASE-PLAN.md).

| Bảng | Vai trò |
|---|---|
| `users` | Số lượt và thống kê của từng người |
| `turn_ledger` | Sổ cái cộng/trừ lượt; chặn sửa và xóa |
| `prizes` | Trọng số, kho, giới hạn mỗi thuê bao |
| `prize_codes` | Mã quà, không trùng |
| `spins` / `gifts` | Lượt quay / quà đã phát |

| Quà | Kho | Tối đa/thuê bao |
|---|---|---|
| `concert_ticket` | 500 cặp | 2 |
| `voucher_50k` (Green SM), `voucher_100k` (WinMart), `voucher_be_50k` (be) | 100 mỗi loại | 1 mỗi loại |
| `try_again` (không có quà) | – | – |

Có `DATABASE_URL` thì dùng PostgreSQL. Không có thì chạy bằng bộ nhớ (chỉ để dev: mất dữ liệu khi tắt, không có hạn mức và kho). Với `NODE_ENV=production`, thiếu `DATABASE_URL` thì server không khởi động.

---

## 3. API Reference

### Xác thực

* **Partner trigger:** header `X-Client-Id: <clientId>` + `X-Api-Key: <key>` (xác thực máy ↔ máy).
* **Browser:** HttpOnly cookie `mh_session` (token JWT) + `mh_uid`. Set 1 lần ở `GET /entry?userId=&token=` (browser) rồi 302 về `/wheel` sạch. JS không thấy token, chỉ gọi `GET /v1/session` để hiển thị lượt.
* **Spin (curl fallback):** `Authorization: Bearer <token>` hoặc body `{token}`.
* **Admin:** `Authorization: Bearer <admin JWT>` cho management.
  Tạo token admin demo: `node -e "console.log(require('./lib/auth').sign({scope:'admin'}))"`.
* JWT payload: `{ sub, scope, userId?, iat, exp }` — role `admin` cho management.

### Endpoints

| # | Method | Path | Auth | Body / Query | Response (2xx) |
|---|---|---|---|---|---|
| 1 | GET | `/healthz` | — | — | `{ok:true, service, time}` |
| 2 | GET | `/entry` | query 1 lần | `?userId=&token=` | Browser → `302 /wheel` + Set-Cookie; API → `{valid, userId, availableTurns, gifts}` |
| 3 | GET | `/wheel` | cookie | — | HTML vòng quay (401 page nếu thiếu cookie) |
| 4 | GET | `/v1/session` | cookie | — | `{userId, availableTurns, gifts}` |
| 5 | POST | `/logout` | cookie | — | `{ok:true}` + xóa cookie |
| 6 | POST | `/v1/auth/verify` | body/token/cookie | `{token, userId?}` | `{valid:true, userId}` |
| 7 | POST | `/v1/trigger` | partner | `{userId, amount=1, source?}` | `{userId, added, availableTurns, totalEarned}` |
| 8 | POST | `/v1/spin` | cookie/Bearer/body | `{userId, token? (fallback)}` | `{spinId, userId, remaining, gift}` |
| 9 | GET | `/v1/users` | admin | — | `{users:[summary…]}` |
| 10 | GET | `/v1/users/:userId` | admin | — | `{summary, gifts, history}` |
| 11 | PATCH | `/v1/users/:userId/turns` | admin | `{delta}` (số nguyên) | `{userId, availableTurns}` |
| – | GET / POST | `/v1/demo/points`, `/v1/demo/contribute` | cookie | `{points}` | Điểm Xanh giả lập theo user, tắt ở production |
| 12 | GET | `/v1/prizes` | admin | — | `{prizes:[kho, hạn mức, số mã còn]}` (rỗng khi chạy bộ nhớ) |
| 13 | GET | `/admin` | — (API bên trong cần admin JWT) | — | HTML dashboard |

Lỗi hay gặp: `401 missing userId or token` (entry), `401 missing session cookie` (session/wheel),
`401 missing X-Client-Id / X-Api-Key` (trigger), `401 admin token required`, `404 user not found`, `409 no turns left`, `503 service unavailable` (mất kết nối database).

### Ví dụ curl (live)

```bash
BASE=https://moneyhunter.nexlogvn.tech
# 1) Đối tác cộng 1 lượt
curl -s $BASE/v1/trigger \
  -H "X-Client-Id: mygreen" -H "X-Api-Key: mygreen_api_key_test" \
  -H "Content-Type: application/json" -d '{"userId":"USR_001","amount":1,"source":"btn"}'
# → {"userId":"USR_001","added":1,"availableTurns":3,"totalEarned":3}

# 2) Vào app bằng browser — token chỉ qua URL 1 lần, xong set cookie + 302 về /wheel sạch
TOKEN=$(curl -s $BASE/token-demo | node -e "const d=process.stdin;let t='';d.on('data',c=>t+=c);d.on('end',()=>console.log(JSON.parse(t).token))")
curl -s -H 'Accept: text/html' "$BASE/entry?userId=USR_001&token=$TOKEN" -L -c jar.txt
# jar giờ có mh_session HttpOnly Secure — token không còn trên URL

# 3) Quay bằng cookie (JS thật) — không cần token trong body
curl -s -b jar.txt $BASE/v1/spin -H "Content-Type: application/json" \
  -d '{"userId":"USR_001"}'
# → {"spinId":"spin_...","remaining":2,"gift":{...,"prizeId":"concert_ticket","code":"MG-SNN-XXXX"}}

# 4) Xem session/lượt (wheel.html gọi endpoint này)
curl -s -b jar.txt $BASE/v1/session

# 5) Quản trị theo userId
curl -s $BASE/v1/users/USR_001 -H "Authorization: Bearer $TOKEN"
```

---

## 4. Cách chạy & test

### Yêu cầu

Node ≥ 20.12. Docker Desktop nếu chạy PostgreSQL trên máy cá nhân.

### Chạy nhanh, không cần database

```bash
npm install
npm start          # http://localhost:8787
```

Dữ liệu nằm trong bộ nhớ, có sẵn `USR_001` (2 lượt) và `USR_002`.

### Chạy đầy đủ với PostgreSQL

1. Cài thư viện, bật PostgreSQL (cổng `55432`) và tạo database dev (chỉ lần đầu):

```bash
npm install
docker compose up -d --wait
docker compose exec -T db psql -U mh_dev -d postgres -c "CREATE DATABASE moneyhunter_dev"
```

2. Tạo file `.env` ở thư mục gốc (đã nằm trong `.gitignore`, server và các script tự đọc):

```ini
DATABASE_URL=postgres://mh_dev:mh_dev_only@127.0.0.1:55432/moneyhunter_dev
```

3. Tạo bảng, seed user demo và chạy:

```bash
npm run migrate
npm run seed:demo
npm start
```

| Trang | Địa chỉ |
|---|---|
| Dashboard admin | http://localhost:8787/admin |
| Trang demo vận hành | http://localhost:8787/demo |
| Vòng quay | mở link in ra khi `npm start` (`Entry example`), đổi `userId` nếu cần |

Vào thẳng vòng quay bằng một user demo (PowerShell):

```powershell
Start-Process ("http://localhost:8787/entry?userId=DEMO_016&token=" + (Invoke-RestMethod http://localhost:8787/token-demo).token)
```

Tắt database: `docker compose down` (**xóa luôn dữ liệu**, lần sau phải tạo lại database). Muốn giữ dữ liệu: `docker compose stop`.

### Seed 20 user demo

`npm run seed:demo` tạo `DEMO_001` … `DEMO_020`. Chạy lại không cộng thêm. Script từ chối production và database không phải `*_dev` / `*_test` trên máy cá nhân, vì seed trừ kho quà. Mỗi user có số Điểm Xanh giả lập riêng (0–3.000); user khác mặc định 0. Quà ngẫu nhiên, mã không có giá trị.

| User | Tình huống |
|---|---|
| 001–002 | Chưa có lượt |
| 003–006 | Còn lượt, chưa quay |
| 007–010 | Đã hết lượt |
| 011–016 | Đang chơi dở |
| 017–018 | Chơi nhiều |
| 019–020 | Quay 20 và 25 lần, dễ chạm trần quà |

### Dashboard admin

Mở `/admin` và nhập admin JWT. Trên localhost có nút **Dùng token demo**. Tạo token bằng tay (dùng đúng `JWT_SECRET` của server, hạn 24 giờ):

```bash
node -e "require('./lib/env');console.log(require('./lib/auth').sign({scope:'admin',sub:'admin'}))"
```

* Tổng quan người dùng, lượt, quà; kho từng loại quà (cần PostgreSQL).
* Tìm, lọc, sắp xếp, phân trang người dùng; xuất CSV.
* Chi tiết: quà (mã được che), lịch sử, cộng/trừ lượt có xác nhận.

Token chỉ lưu trong `sessionStorage` của tab và bị xóa khi đăng xuất.

### Lệnh

| Lệnh | Việc |
|---|---|
| `npm start` | Chạy server |
| `npm run migrate` | Tạo/cập nhật bảng |
| `npm run seed:demo` | Tạo 20 user demo |
| `npm run codes:import -- <prize_id> <file>` | Nhập mã quà thật, mỗi dòng một mã |
| `npm run reconcile` | Đối soát lượt, kho, mã; lệch thì exit 1 |
| `npm test` | 27 test API (chạy bộ nhớ nếu shell không có `DATABASE_URL`) |
| `npm run test:pg` | 27 test database. **Xóa sạch** database `moneyhunter_test` |

### Biến môi trường

| Biến | Mô tả |
|---|---|
| `DATABASE_URL` | Kết nối PostgreSQL, bắt buộc ở production |
| `PRIZE_CODE_MODE` | `generate` (mặc định, tự sinh mã) hoặc `pool` (mã thật đã nhập) |
| `PORT` | Mặc định `8787` |
| `JWT_SECRET`, `MYGREEN_API_KEY` | Phải đổi ở production |
| `SEED_DEMO=1` | Thêm `USR_001`, `USR_002` vào PostgreSQL khi khởi động (bị bỏ qua ở production) |

### Production (Lightsail `nexlog-prod` · `54.169.224.21`)

```bash
ssh -i ~/.ssh/nexlog-2026.pem ubuntu@54.169.224.21
cd ~/moneyhunter
npm ci --omit=dev
npm run migrate      # cần DATABASE_URL trong .env
pm2 restart moneyhunter && pm2 save
```

* PM2 app `moneyhunter` (fork, port **8787**), ecosystem: [`ecosystem.config.js`](ecosystem.config.js).
* HTTPS qua Cloudflare Tunnel `nexlog` (`/etc/cloudflared/config.yml` — đã thêm ingress
  `moneyhunter.nexlogvn.tech → http://127.0.0.1:8787`). Restart tunnel: `sudo systemctl restart cloudflared`.
* DNS: `cloudflared tunnel route dns nexlog moneyhunter.nexlogvn.tech`.

---

### ⚠️ Phải xử lý trước go-live

* `/token-demo` đang cấp token admin công khai; link vào vòng quay mẫu cũng chứa token admin. Cần khóa và thay bằng token riêng cho người chơi.
* Đổi `JWT_SECRET`, `MYGREEN_API_KEY`; đặt `PRIZE_CODE_MODE=pool` và nhập mã thật.
* Chốt tỷ lệ trúng: hiện `try_again` có trọng số 0.
* Chưa có: backup, gửi SMS, chặn theo thời gian chương trình, tài khoản admin riêng, xóa user (API `DELETE` chưa xóa thật).

## 5. Trang demo & màn quay

* **Màn quay thực tế** (token sạch URL): https://moneyhunter.nexlogvn.tech/wheel
  — vào bằng `GET /entry?userId=&token=` 1 lần → server set cookie HttpOnly → 302 về `/wheel`.
  JS không thấy token, chỉ gọi `GET /v1/session` để đọc lượt.
* **Trang demo vận hành** (chỉ dev): https://moneyhunter.nexlogvn.tech/demo
  * **Cột trái** — 3 bước vận hành thật: Trigger (+lượt) → Vào app (`/entry?userId=&token=`) → Quay (`/v1/spin`).
  * **Giữa** — điện thoại tiền thân của app đối tác (gate → vòng quay → kết quả → quà của tôi).
  * **Cột phải** — quản lý theo `userId` (admin) + nút test toàn trình + log.

---

## 🚀 Hướng dẫn tích hợp cho đối tác

### A. Gắn link vào app (1 bước duy nhất)

```text
https://moneyhunter.nexlogvn.tech/entry?userId=USR_001&token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzY29wZSI6ImFkbWluIiwic3ViIjoiYWRtaW4iLCJpYXQiOjE3OTU0MzQ4ODMsImV4cCI6MTc5NTUyMTI4M30.cDamjW-ZBVm9HKOnsI2KQbus1NV7953IFf0SRLUBl9Y
```

Thay `USR_001` bằng `userId` thật của người dùng. Mở link trên trình duyệt là vào đúng màn
quay, không qua menu/giữa. Cookie `mh_session` HttpOnly + Secure được set tự động, URL sạch ngay.

### B. Cộng lượt quay (khi user hoàn thành nhiệm vụ)

```bash
curl -s https://moneyhunter.nexlogvn.tech/v1/trigger \
  -H "X-Client-Id: mygreen" -H "X-Api-Key: mygreen_api_key_test" \
  -H "Content-Type: application/json" \
  -d '{"userId":"USR_001","amount":1,"source":"mygreen-button"}'
# => {"userId":"USR_001","added":1,"availableTurns":3,"totalEarned":3}
```

Chưa có `userId` thì tự tạo. Gọi 1 lần cho mỗi nhiệm vụ (đặt xe, gửi tiết kiệm, thanh toán).

### C. Quay (không cần gọi thủ công — vòng quay tự trừ)

User quay trong `/wheel` → JS tự gọi `POST /v1/spin` kèm cookie → 1 lượt bị trừ, quà được ghi thẳng vào `userId` (không cần truyền token). Hết lượt → `409 no turns left`, hiện nút về app đối tác.

### D. Bảng link đầy đủ

| Link | Dùng cho | Ghi chú |
|---|---|---|
| `/entry?userId=&token=` | **Gắn vào app đối tác** (icon quay thưởng) | Cửa duy nhất token qua URL; xong set cookie + 302 `/wheel` sạch |
| `/wheel` | Màn quay thực tế sau khi đã có cookie | Đừng gắn trực tiếp — chưa có cookie sẽ về `401` |
| `/demo` | Dev test toàn trình (trigger/entry/spin/mgmt) | Không cho user thật dùng |
| `/admin` | Quản trị người dùng | Cần admin JWT |
| `/healthz` | Giám sát uptime | Trả `{"ok":true}`; mất database → `503` |

### E. Lỗi thường gặp

* `401 missing userId or token` → link thiếu 1 trong 2 tham số.
* `401 missing session cookie` → vào thẳng `/wheel` khi chưa qua `/entry`.
* `409 no turns left` → chưa trigger lượt nào cho `userId` này.
* Cookie không lưu (WebView) → app đối tác phải bật lưu cookie / cho phép trình duyệt mở link ngoài.

---

## 6. Roadmap production

| Việc | Chi tiết |
|---|---|
| DB thay in-memory | ✅ Đã có PostgreSQL; còn backup và staging |
| JWT prod | `JWT_SECRET` env riêng, RS256, refresh token, rotation |
| Partner mgmt | `X-Api-Key` quản lý theo partner, rate-limit, IP allowlist |
| Quà thật | Đã có kho mã (`PRIZE_CODE_MODE=pool`); còn gửi SMS/webhook |
| Vận hành | `.env`, Dockerfile, CI (`npm test` + deploy PM2/systemd), log tập trung |

---

## 7. Cấu trúc repo

```
moneyhunter/
├── server.js            # entry, in JWT demo khi boot
├── lib/
│   ├── auth.js          # JWT HS256 sign/verify
│   ├── session.js       # HttpOnly cookie mh_session/mh_uid (set/parse/clear)
│   ├── env.js           # nạp .env
│   ├── store.js         # chọn PostgreSQL hoặc bộ nhớ
│   ├── store-pg.js      # lượt, quà, kho trên PostgreSQL
│   ├── books.js         # bản bộ nhớ cho dev
│   ├── migrate.js       # chạy migrations/*.sql
│   └── router.js        # tất cả route
├── migrations/          # schema SQL
├── scripts/             # migrate, seed-demo, import-codes, reconcile
├── public/
│   ├── wheel.html       # màn quay (/wheel)
│   ├── admin.html       # dashboard admin (/admin)
│   └── index.html       # trang demo vận hành, chỉ cho dev
├── asset/               # hình ảnh giao diện
├── test/run.js          # 27 test API
├── test/pg.js           # 27 test PostgreSQL
├── docs/
│   ├── DATABASE-PLAN.md # lựa chọn và thiết kế database
│   ├── FLOW-UI-PLAN.md  # flow và giao diện
│   ├── API.md           # chi tiết request/response
│   ├── DEPLOY.md        # hướng dẫn deploy Lightsail + tunnel
│   └── TEAM-ROADMAP.md  # phân việc expert / fresh + sprint plan
├── ecosystem.config.js  # PM2
├── docker-compose.yml   # PostgreSQL cho dev/test
└── package.json
```

*Xem [`docs/API.md`](docs/API.md) để xem schema đầy đủ và [`docs/DEPLOY.md`](docs/DEPLOY.md) để deploy từ đầu.*
*Xem [`docs/TEAM-ROADMAP.md`](docs/TEAM-ROADMAP.md) để chia việc cho team.*
