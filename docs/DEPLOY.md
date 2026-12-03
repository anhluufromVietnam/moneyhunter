# Money Hunter — Hướng dẫn deploy

## Hạ tầng hiện tại

| Thành phần | Giá trị |
|---|---|
| Máy chủ (Lightsail) | `nexlog-prod` — `54.169.224.21` (Singapore Zone A, 4GB RAM / 2 vCPU / 80GB SSD) |
| Key PEM | `~/.ssh/nexlog-2026.pem` |
| Người dùng SSH | `ubuntu` |
| Domain chính | `nexthunter.nexlogvn.tech` (từ 29/11/2026) |
| Domain cũ (song song) | `moneyhunter.nexlogvn.tech` — vẫn trỏ về cùng app `127.0.0.1:8787` |
| App | PM2 `moneyhunter` fork, port **8787**, thư mục `~/moneyhunter` |
| HTTPS | Cloudflare Tunnel `nexlog` (`1cf5860b-7cef-4b52-9c7a-1a9b56ed86df`) qua `cloudflared` systemd |
| Database | PostgreSQL 16 trên chính server (`127.0.0.1:5432`, DB `moneyhunter`, role `moneyhunter`) — bắt buộc ở production |

## 1. Thêm / cập nhật code (rsync — cách đang dùng)

> **Trước khi deploy:** chạy `npm test` ở máy local (phải pass 65/65).
> **Không** đồng bộ `.env`, `.git`, `node_modules` — `.env` production nằm sẵn trên server (chmod 600).

```bash
# 1) Backup bản đang chạy trên server (để rollback)
ssh -i ~/.ssh/nexlog-2026.pem ubuntu@54.169.224.21 \
  'mkdir -p ~/mh-backups && tar -czf ~/mh-backups/moneyhunter-$(date +%Y%m%d-%H%M%S)-before.tar.gz \
     --exclude=moneyhunter/node_modules -C ~ moneyhunter'

# 2) Đồng bộ code từ worktree (TUYỆT ĐỐI không thêm --delete khi thư mục đích còn .git cũ)
rsync -az -e "ssh -i ~/.ssh/nexlog-2026.pem" \
  --exclude '.git' --exclude 'node_modules/' --exclude '.env' \
  --exclude 'docs/screenshots/' --exclude '._*' \
  ./ ubuntu@54.169.224.21:~/moneyhunter/

# 3) Cài deps + migrate + test trên server, rồi restart
ssh -i ~/.ssh/nexlog-2026.pem ubuntu@54.169.224.21
cd ~/moneyhunter
npm ci --omit=dev
npm run migrate                           # 001..004; fail thì DỪNG, không restart
npm test                                  # phải pass 65/65
pm2 restart moneyhunter --update-env
pm2 save
pm2 logs moneyhunter --lines 10
curl -s http://127.0.0.1:8787/healthz
```

## 2. Tunnel / domain

Ingress trong `/etc/cloudflared/config.yml` (tunnel chung `nexlog`):

```yaml
  - hostname: moneyhunter.nexlogvn.tech
    service: http://127.0.0.1:8787
  - hostname: nexthunter.nexlogvn.tech
    service: http://127.0.0.1:8787
```

Thêm domain mới (đã làm cho `nexthunter.nexlogvn.tech` ngày 29/11/2026):

```bash
sudo cp /etc/cloudflared/config.yml /etc/cloudflared/config.yml.bak-$(date +%Y%m%d-%H%M%S)
# thêm block hostname mới dưới block moneyhunter, rồi BẮT BUỘC validate trước khi restart:
cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate   # phải ra OK
cloudflared tunnel route dns nexlog nexthunter.nexlogvn.tech
sudo systemctl restart cloudflared
sudo systemctl status cloudflared --no-pager
```

> ⚠️ Kiểm chứng từ bên ngoài bằng `curl` hoặc trình duyệt thật. Client không có
> User-Agent trình duyệt (python-urllib mặc định) có thể bị Cloudflare chặn `403 error code: 1010` — đó là chặn bot, không phải app lỗi.

> ⚠️ Đừng tách tunnel riêng cho moneyhunter — giữ chung tunnel `nexlog` vì
> đúng zone `nexlogvn.tech`. Tunnel cũ `4cbea533… (moneyhunter)` tạo lúc thử nghiệm
> không có connection nào, có thể xóa: `cloudflared tunnel delete 4cbea533-b62c-4571-8487-becce552f260`.

## 3. Kiểm chứng sau deploy

```bash
curl -s https://nexthunter.nexlogvn.tech/healthz
# {"ok":true,"service":"wheel-provider",...}
curl -s https://moneyhunter.nexlogvn.tech/healthz   # domain cũ phải vẫn sống song song
curl -s -o /dev/null -w '%{http_code}\n' https://nexthunter.nexlogvn.tech/login   # 200
```

Luồng đầy đủ (dùng key thật từ `.env`, **không in key ra log/báo cáo**): đăng nhập
`POST /admin/login` → `POST /v1/trigger` (Bearer Partner Key, +đúng 1 lượt) →
`POST /v1/session/deeplink` (link phải thuộc host `nexthunter.nexlogvn.tech`) →
`GET /entry?token=...` (kỳ vọng `302 /wheel` + Set-Cookie) → `GET /v1/wheel`
(12 ô, 2 ô vé) → `GET /v1/happy-hours` → `POST /v1/spin`.
Kết quả verify go-live 29/11/2026: tất cả pass (xem checklist ở cuối file này).

## 4. Biến môi trường production (`~/moneyhunter/.env`, chmod 600, không commit)

| Biến | Mô tả |
|---|---|
| `PORT` | Cổng listen (`8787`) |
| `NODE_ENV` | `production` (cũng đặt trong `ecosystem.config.js`) |
| `DATABASE_URL` | `postgres://moneyhunter:<pass>@127.0.0.1:5432/moneyhunter` — **bắt buộc**, thiếu là app không khởi động |
| `JWT_SECRET` | Secret ký JWT (`lib/auth.js`) |
| `PARTNER_API_KEY` | Partner Loyalty Green: `Authorization: Bearer <key>` cho trigger/deeplink |
| `MYGREEN_API_KEY` | Legacy partner (`X-Client-Id: mygreen` + `X-Api-Key`) |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Đăng nhập trang Admin (`/login`); user mặc định `admin` |
| `PUBLIC_BASE_URL` | `https://nexthunter.nexlogvn.tech` — gốc để tạo deeplink (`/entry?token=...`) |

## 5. Rollback nhanh

```bash
# App: khôi phục bản backup trước khi ghi đè (ví dụ bản go-live 29/11/2026)
ssh -i ~/.ssh/nexlog-2026.pem ubuntu@54.169.224.21
tar -xzf ~/mh-backups/moneyhunter-20261129-105043-before.tar.gz -C ~   # ghi đè ~/moneyhunter, giữ nguyên .env hiện tại nếu cần
cd ~/moneyhunter && npm ci --omit=dev && pm2 restart moneyhunter && pm2 save

# Tunnel/domain: khôi phục ingress cũ
sudo cp /etc/cloudflared/config.yml.bak-20261129-105154 /etc/cloudflared/config.yml
sudo systemctl restart cloudflared

# DNS: cloudflared không có lệnh xóa route — xóa CNAME nexthunter trong Cloudflare Dashboard (zone nexlogvn.tech)
```

## 6. Lưu ý bảo mật

* Không commit secret (`JWT_SECRET`, API key production, `~/.ssh/*.pem`) vào git — xem `.gitignore`.
* `/token-demo` chỉ phục vụ `/demo` — tắt ở production.
* Production bắt buộc có `DATABASE_URL`; chỉ dev không có biến này mới dùng bộ nhớ.

## 7. PostgreSQL

Production dùng PostgreSQL 16 cài trực tiếp trên server (từ 29/11/2026 — trước đó bản cũ chạy không cần DB). Đặt trong `~/moneyhunter/.env` (chmod 600, không commit):

| Biến | Mô tả |
|---|---|
| `DATABASE_URL` | `postgres://moneyhunter:<pass>@127.0.0.1:5432/moneyhunter` |
| `PRIZE_CODE_MODE` | `pool`: mã thật đã nhập — **bắt buộc ở production** (thiếu là server không khởi động); `generate`: tự sinh, chỉ dùng dev |

```bash
npm ci --omit=dev
npm run migrate                                   # trước khi restart (001_init, 002_demo_points, 003_loyalty_green, 004_gameplay)
npm run codes:import -- concert_ticket:hn ma-ha-noi.txt    # 270 mã vé Hà Nội, mỗi dòng một mã
npm run codes:import -- concert_ticket:hcm ma-hcm.txt      # 130 mã vé TP.HCM
npm run reconcile                                 # đối soát, lệch thì exit 1
pm2 restart moneyhunter
```

Test trên máy cá nhân (xóa sạch DB `*_test`): `docker compose up -d --wait && npm run test:pg`

## 8. Nhật ký go-live `nexthunter.nexlogvn.tech` (29/11/2026)

- Cài PostgreSQL 16 trên server, tạo DB/role `moneyhunter`, viết `~/moneyhunter/.env` (chmod 600) gồm `DATABASE_URL`, `JWT_SECRET`, `PARTNER_API_KEY`, `MYGREEN_API_KEY`, `ADMIN_USERNAME`/`ADMIN_PASSWORD`, `PUBLIC_BASE_URL=https://nexthunter.nexlogvn.tech`.
- Backup trước deploy: `~/mh-backups/moneyhunter-20261129-105043-before.tar.gz` · backup tunnel: `/etc/cloudflared/config.yml.bak-20261129-105154`.
- rsync code mới → `npm ci --omit=dev` → `npm run migrate` (áp đủ 001–004) → test trên server 65/65 → `pm2 restart moneyhunter --update-env` (online).
- Thêm ingress `nexthunter.nexlogvn.tech`, validate OK, `tunnel route dns` tạo CNAME, restart `cloudflared` (active).
- Verify qua domain mới: `GET /healthz` 200 · `GET /login` 200 · admin login 200 · trigger +1 lượt · deeplink host đúng + hạn 300s · entry `302 /wheel` + Set-Cookie · wheel 12 ô/2 ô vé, kho 500 · happy-hours seed sáng/chiều · spin `try_again` trừ đúng lượt. Domain cũ `moneyhunter.nexlogvn.tech` vẫn 200 song song.
