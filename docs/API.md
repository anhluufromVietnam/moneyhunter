# Money Hunter × Loyalty Green — API chi tiết

Base URL: `https://moneyhunter.nexlogvn.tech` (env `PUBLIC_BASE_URL`) · Trang quản trị/minh hoạ: `/login` → `/admin` · Hướng dẫn tổng: [`README.md`](../README.md)

## Xác thực

| Loại | Cách truyền | Dùng cho |
|---|---|---|
| Partner API Key (chuẩn Loyalty Green) | `Authorization: Bearer <PARTNER_API_KEY>` | `POST /v1/trigger`, `POST /v1/session/deeplink` (server → server) |
| Partner legacy | `X-Client-Id: mygreen` + `X-Api-Key: <MYGREEN_API_KEY>` | Trigger luồng cũ (tương thích chuyển đổi) |
| Deeplink token | `GET /entry?token=<token>` (1 lần, 300s) | WebView mở game |
| Session cookie | `mh_session` + `mh_uid` (HttpOnly, server set ở `/entry`) | `GET /wheel`, `POST /v1/spin`, `GET /v1/session`, `POST /logout` |
| Admin web cookie | `mh_admin` (HttpOnly, set khi `POST /admin/login`) | `/api/admin/*`, `/v1/users*`, `/v1/prizes` |
| Admin JWT (fallback) | `Authorization: Bearer <JWT scope=admin>` | API quản lý qua curl/test |

Không log token thô. Deeplink token chỉ lưu SHA-256 hash.

## 1. `GET /healthz`
```bash
curl -s $BASE/healthz
# 200 {"ok":true,"service":"wheel-provider","time":"..."}  (503 khi DB lỗi ở chế độ Postgres)
```

## 2. `POST /v1/trigger` — ghi nhận donate, cộng đúng 01 lượt
```bash
curl -s $BASE/v1/trigger -H "Authorization: Bearer $PARTNER_API_KEY" -H "Content-Type: application/json" \
  -d '{"userId":"USR_001","amount":1,"source":"loyalty-green","donate_points":500,"request_id":"donate-20261127-000001"}'
# 200 {"success":true,"userId":"USR_001","added":1,"availableTurns":3,"totalEarned":3,"idempotent":false,"request_id":"donate-20261127-000001","donate_points":500}
# Retry cùng request_id -> cùng kết quả, "idempotent":true, KHÔNG cộng thêm
# 401 thiếu/sai partner key · 400 userId required · 409 request_id đã dùng cho request khác
```
- **Bắt buộc `request_id`** (hoặc header `Idempotency-Key`): thiếu → `400 {"code":"request_id_required"}`. `amount` bị bỏ qua, mỗi giao dịch luôn +1 lượt.
- Ngoài 05/12/2026 00:00 – 20/12/2026 23:59 giờ VN → `403 program_not_started` / `program_ended`, không cộng lượt.
- Giao dịch donate (có `request_id`/`donate_points`/`source: loyalty-green`) **luôn +1 lượt** bất kể `amount`/`donate_points`, với điều kiện `donate_points` **≥ 100** (env `MIN_DONATE_POINTS`).
- Dưới mức tối thiểu: `400 {"error":"donate_points must be at least 100","code":"below_min_donate_points","min_donate_points":100}`; thiếu `donate_points`: `400 code: donate_points_required`. Không cộng lượt, không ghi sổ (gửi lại cùng `request_id` sau khi sửa vẫn được).
- `request_id` (hoặc header `Idempotency-Key`) duy nhất theo đối tác; lưu vĩnh viễn trong sổ `turn_ledger` kèm `donate_points`.
- Luồng cũ không có các trường trên: cộng theo `amount` (mặc định 1) như trước.

## 3. `POST /v1/session/deeplink` — cấp deeplink (mới)
```bash
curl -s $BASE/v1/session/deeplink -H "Authorization: Bearer $PARTNER_API_KEY" -H "Content-Type: application/json" \
  -d '{"account_id":"USR_001"}'
# 200 {"success":true,"deeplink":"https://moneyhunter.nexlogvn.tech/entry?token=...","expires_in":300}
# 400 {"success":false,"error":"account_id required"} · 401 partner key
```
Token: random 32 byte, lưu hash, hạn 300s, dùng 1 lần, gắn `account_id`.

## 4. `GET /entry?token=...` — Entry Gate (mới, cho WebView)
```text
webView.loadUrl(deeplink)
```
- Hợp lệ → claim nguyên tử (đánh dấu đã dùng) → `Set-Cookie: mh_session=...; HttpOnly; SameSite=Lax; Secure(HTTPS)` → `302 Location: /wheel`.
- Sai/đã dùng/hết hạn/thu hồi → `401 {"error":"invalid or expired token"}` (gộp chung, không lộ chi tiết); trình duyệt nhận trang lỗi 401.
- Tương thích cũ: `GET /entry?userId=<id>&token=<JWT>` vẫn hoạt động (API → JSON `valid`, trình duyệt → cookie + 302).

## 5. `GET /wheel`, `GET /v1/session`, `POST /logout` — giữ nguyên
```bash
curl -s -b jar.txt $BASE/wheel        # 200 HTML khi có cookie; không cookie -> 302 /entry
curl -s -b jar.txt $BASE/v1/session   # {"userId":"USR_001","availableTurns":2,"gifts":[...]}
curl -s -b jar.txt -X POST $BASE/logout  # xoá cookie
```

## 6. `POST /v1/spin` — giữ nguyên
Ưu tiên cookie phiên; fallback Bearer/body `token` cho curl/test.
```bash
curl -s -b jar.txt $BASE/v1/spin -H "Content-Type: application/json" -d '{"userId":"USR_001"}'
# 200 {"spinId":"...","userId":"USR_001","remaining":2,"gift":{"giftId":"...","prizeId":"...","label":"...","code":"MG-...","expiresAt":"...","grantedAt":"..."}}
# 401 chưa có phiên/token · 404 user not found · 409 no turns left
# Postgres: quà hết kho/chạm trần -> gift.prizeId = "try_again", code/expiresAt = null
```

## 7. Admin web (cookie `mh_admin`)
```bash
curl -s -X POST $BASE/admin/login -H "Content-Type: application/json" -c jar-admin.txt \
  -d '{"username":"admin","password":"<ADMIN_PASSWORD do operator đặt>"}'   # 200 + Set-Cookie HttpOnly; 401 sai; 429 khoá 15' sau 5 lần sai; 503 chưa cấu hình
curl -s -b jar-admin.txt $BASE/api/admin/overview
# {"users":[...],"prizes":[...],"ledger":[{userId,requestKey,donatePoints,amount,at,...}],"tokens":[{tokenMasked,accountId,expiresAt,usedAt,status}],"stats":{...}}
curl -s -X POST -b jar-admin.txt $BASE/api/admin/playground/trigger -H "Content-Type: application/json" \
  -d '{"userId":"USR_001","donate_points":500,"request_id":"demo-1"}'   # proxy phía server, không lộ PARTNER_API_KEY
curl -s -X POST -b jar-admin.txt $BASE/api/admin/playground/deeplink -H "Content-Type: application/json" -d '{"account_id":"USR_001"}'
curl -s -X POST -b jar-admin.txt $BASE/admin/logout
```

## 8. Quản lý bằng JWT admin (giữ nguyên)
```bash
curl -s $BASE/v1/users -H "Authorization: Bearer $ADMIN_JWT"
curl -s $BASE/v1/users/USR_001 -H "Authorization: Bearer $ADMIN_JWT"
curl -s -X PATCH $BASE/v1/users/USR_001/turns -H "Authorization: Bearer $ADMIN_JWT" -H "Content-Type: application/json" -d '{"delta":1}'
curl -s $BASE/v1/prizes -H "Authorization: Bearer $ADMIN_JWT"
# Chưa đăng nhập/không có quyền -> 401 {"error":"admin authentication required"}
```

## 9. Demo points (chỉ dev, tắt ở production) & `/token-demo`
Giữ nguyên hành vi cũ: `/v1/demo/points`, `/v1/demo/contribute` theo cookie phiên; `/token-demo` chỉ cho trang demo local.

## 10. Gameplay mới — Vòng quay 12 ô + Happy Hour (kể từ `004_gameplay.sql`)

**Vòng quay:** `POST /v1/spin` giữ nguyên hợp đồng cũ nhưng chỉ trả `concert_ticket` (vé, có mã thật) hoặc `try_again` (lời chúc). 12 ô gồm 2 ô vé + 10 ô lời chúc (`wheel_slots`); ô vé hết kho/mã tự thành lời chúc. Response thêm `gift.slotPosition`, `gift.blessing`, `gift.source`. Đây là **breaking change** so với vòng quay cũ (không còn `voucher_50k`, `voucher_100k`, `voucher_be_50k` tại spin).

**Happy Hour seed mặc định:** `hh_morning` 10:00–11:00 · quota 50/ngày · từ 100 Điểm Xanh · 1 lượt; `hh_afternoon` 15:00–16:00 · quota 50/ngày · trên 200 Điểm Xanh · 2 lượt. Điểm Xanh của user = tổng `donate_points` từ trigger + điểm giả lập demo.

| Endpoint | Quyền | Mô tả |
|---|---|---|
| `GET /v1/wheel` | session cookie | `{slots[12], ticketStock{total,used,remaining}}` |
| `GET /v1/happy-hours` | session cookie | `{userId, availableTurns, greenPoints, date, now, sessions[]}`; trạng thái: `open/upcoming/ended/sold_out/claimed/disabled` |
| `POST /v1/happy-hours/:sessionId/claim` | session/admin | Claim atomic. Lỗi: `not_open`/`ended`/`session_disabled`/`sold_out`/`already_claimed` (409), `not_enough_points` (403), `not_enough_turns` (409). Thành công trả `claim.code`, `remainingTurns` (đã trừ đúng `costTurns`) |
| `GET /v1/gifts` | session cookie | `{gifts[] (wheel), happyHour[] (claim), blessings[]}` của đúng user trong cookie |
| `GET/PATCH /api/admin/wheel` · `PATCH /api/admin/wheel/slots/:position` | admin | Xem/sửa 8 ô (`kind/label/blessingId/weight/icon/prizeId`) |
| `GET/POST /api/admin/happy-hours` · `PATCH/DELETE /api/admin/happy-hours/:id` | admin | CRUD phiên (`sessionId,name,startTime,endTime,quota,minGreenPoints,costTurns,voucherLabel,voucherAmount,codePrefix,active`); DELETE = tắt |
| `GET/PATCH /api/admin/happy-hours/vouchers[/:voucherId]` | admin | Config voucher Happy Hour tách riêng vé concert: `label/icon/prizeId/maxPerUser/weight/active` (prize map không đổi qua PATCH) |
| `POST/GET /api/admin/happy-hours/codes` | admin | Nhập kho mã (`{sessionId?, codes[]|codesText}`); mã phiên trước → mã chung → tự sinh theo `code_prefix` khi kho trống |
| `GET /api/admin/users/:userId/gifts` | admin | Quà của từng user (vé + Happy Hour + lời chúc) |
| `PATCH /api/admin/gifts/:claimId` | admin | `{status:"used"|"revoked"|"granted"}` cho voucher Happy Hour |

Quà của tôi dùng chung `GET /v1/gifts`: user chỉ thấy quà của chính mình (user gắn với cookie phiên). Admin setup Happy Hour tại `/admin` tab **Happy Hour**; kho vé Concert nạp theo thành phố: `npm run codes:import -- concert_ticket:hn <file>` / `concert_ticket:hcm <file>`.

**Thay đổi 03/12/2026 (gap report):**
- Phiên khách xác định bằng JWT phiên đã ký (cookie `mh_session`, `scope: user`, có `userId`); cookie `mh_uid` không còn được tin để xác định người dùng.
- `GET /entry?userId=&token=` (luồng JWT cũ): token phải có `userId` trùng, hoặc là JWT admin; server cấp phiên riêng cho user (không dùng thẳng JWT gửi lên). JSON trả về không còn `payload` và mã vé (`code: null`).
- `POST /v1/spin`: khách quay bằng phiên của chính mình. Admin quay hộ (JWT admin + `userId`) chỉ dùng được ngoài production. Ngoài thời gian chương trình → `403 program_not_started` / `program_ended`.
- `GET /v1/session`: không còn `greenPoints`; thêm `program: {status: upcoming|active|ended, start, end}`.
- `GET /v1/wheel` (người chơi): chỉ còn `slots[{position, kind, label, icon, prizeId}]`; `ticketStock`, `ticketRules`, trọng số chỉ trả cho admin.
- Happy Hour tắt hẳn: `GET /v1/happy-hours` và claim trả `410 {"code":"happy_hour_disabled"}` (bật lại bằng `HAPPY_HOUR_ENABLED=1`).
- Admin: `GET /api/admin/winners.csv[?sms_status=pending|sent|failed]` (CSV UTF-8 cho bên gửi SMS: gift_id, user_id, thành phố, mã vé, thời điểm trúng, hạn đổi vé, trạng thái SMS) và `POST /api/admin/winners/sms {giftIds, status}`.
- Quà vé có `city` (`hn`/`hcm`) và hạn đổi theo thành phố: TP.HCM 19/12/2026 00:00, Hà Nội 01/01/2027 00:00 (giờ VN).

## Mã lỗi chung
Xem bảng mã lỗi trong `README.md` §7. DB mất kết nối (Postgres) → `503`; lỗi token deeplink luôn gộp thành `invalid or expired token`.
