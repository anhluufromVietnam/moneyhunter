# Money Hunter: lựa chọn và kế hoạch database

Trạng thái: đã triển khai trong code và test trên PostgreSQL 16; chưa deploy. Schema chuẩn là `migrations/001_init.sql` (bỏ cột `blocked`, thêm `code_prefix`, `label`, `expires_at`). Chưa làm: chặn theo thời gian chương trình, gửi SMS, backup. Go-live 05/12/2026, dừng sửa code 03/12.

## Quyết định: PostgreSQL

| Phương án | Đánh giá |
|---|---|
| **PostgreSQL** | **Chọn.** Transaction và khóa dòng để không phát quá 500 cặp vé; `SKIP LOCKED` để cấp mã; ràng buộc UNIQUE/CHECK; đối soát bằng SQL. Khớp với `TEAM-ROADMAP.md` |
| SQLite | Đủ cho một tiến trình PM2, dễ chạy nhất. Loại vì chỉ một luồng ghi, khó chạy nhiều máy và truy vấn đối soát từ xa |
| MySQL | Làm được, nhưng không có lợi thế nào để đổi khỏi lựa chọn của roadmap |
| MongoDB | Loại: dữ liệu là sổ cái có quan hệ và ràng buộc, không phải document |
| Redis | Không làm nguồn dữ liệu chính. Thêm sau nếu cần rate limit trên nhiều máy |

- **Triển khai:** PostgreSQL trên `nexlog-prod`, chỉ nghe `127.0.0.1`. Nếu máy đang tải nặng hoặc cần tự động chuyển dự phòng, dùng Lightsail Managed PostgreSQL; chỉ đổi `DATABASE_URL`.
- **Thư viện:** `pg` với SQL thuần, migration là file `.sql`. Không cần ORM. Đây là dependency npm đầu tiên của dự án.

## Mô hình dữ liệu

```
users 1─n turn_ledger            prizes 1─n prize_codes
users 1─n spins n─1 prizes       spins 1─1 gifts ─ prize_codes
```

```sql
CREATE TABLE users (
  user_id      text PRIMARY KEY,               -- mã từ My Green, không lưu SĐT
  turns        int NOT NULL DEFAULT 0 CHECK (turns >= 0),
  total_earned int NOT NULL DEFAULT 0,
  total_spent  int NOT NULL DEFAULT 0,
  blocked      boolean NOT NULL DEFAULT false, -- gian lận
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prizes (
  prize_id     text PRIMARY KEY,
  label        text NOT NULL,
  weight       int NOT NULL CHECK (weight >= 0),
  stock_total  int,                            -- NULL = không giới hạn (ô trượt)
  stock_used   int NOT NULL DEFAULT 0 CHECK (stock_used >= 0),
  max_per_user int,
  is_win       boolean NOT NULL DEFAULT true,
  active       boolean NOT NULL DEFAULT true,
  CHECK (stock_total IS NULL OR stock_used <= stock_total)
);

CREATE TABLE spins (
  spin_id    text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users,
  prize_id   text NOT NULL REFERENCES prizes,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE turn_ledger (                     -- chỉ thêm, không sửa/xóa
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users,
  type        text NOT NULL CHECK (type IN ('trigger', 'spin', 'adjust')),
  delta       int NOT NULL CHECK (delta <> 0),
  turns_after int NOT NULL CHECK (turns_after >= 0),
  source      text,
  partner_id  text,
  request_key text,
  spin_id     text UNIQUE REFERENCES spins,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, request_key)             -- chống cộng trùng khi có request_key
);

CREATE TABLE prize_codes (                     -- mã thật do đối tác/BTC cấp
  code     text PRIMARY KEY,
  prize_id text NOT NULL REFERENCES prizes,
  status   text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'granted', 'void')),
  UNIQUE (prize_id, code)
);

CREATE TABLE gifts (
  gift_id    text PRIMARY KEY,
  spin_id    text NOT NULL UNIQUE REFERENCES spins,
  user_id    text NOT NULL REFERENCES users,
  prize_id   text NOT NULL REFERENCES prizes,
  code       text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  sms_status text NOT NULL DEFAULT 'not_required'
             CHECK (sms_status IN ('not_required', 'pending', 'sent', 'failed')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (prize_id, code) REFERENCES prize_codes (prize_id, code)
);

CREATE INDEX ON turn_ledger (user_id, created_at);
CREATE INDEX ON spins (user_id, created_at);
CREATE INDEX ON gifts (user_id, granted_at);
CREATE INDEX ON prize_codes (prize_id) WHERE status = 'available';
```

Dữ liệu ban đầu: giữ nguyên `prizeId` của API.

| prize_id | Kho | Tối đa/thuê bao |
|---|---|---|
| `concert_ticket` | 400 cặp (225 HN + 175 HCM) | không giới hạn |
| `voucher_50k` (Green SM) | 100 | 1 |
| `voucher_100k` (WinMart) | 100 | 1 |
| `voucher_be_50k` | 100 | 1 |
| `try_again` | không giới hạn | không áp dụng |

Trọng số chưa đặt: cần tỷ lệ trúng được duyệt. Mỗi cặp vé là một `code` (hạng vé gắn theo mã nếu BTC cung cấp).

## Transaction quay

Mọi lượt quay khóa theo cùng thứ tự `users → prizes → prize_codes` để tránh deadlock.

1. `SELECT … FROM users WHERE user_id = $1 FOR UPDATE`. Hết lượt: rollback, trả 409.
2. Đếm quà đã nhận theo loại; loại các quà chạm trần hoặc hết kho.
3. Chọn ngẫu nhiên theo trọng số bằng `crypto.randomInt`. Phần trọng số của quà bị loại chuyển sang `try_again`, để tỷ lệ quà còn lại không tăng.
4. Nếu trúng: `UPDATE prizes SET stock_used = stock_used + 1 WHERE prize_id = $1 AND stock_used < stock_total`. Không cập nhật được dòng nào thì thành `try_again`.
5. Lấy mã: `SELECT code … WHERE status = 'available' LIMIT 1 FOR UPDATE SKIP LOCKED`, rồi đổi sang `granted`. Hết mã thì hoàn bước 4 bằng savepoint và thành `try_again`; đồng thời cảnh báo vận hành.
6. Trừ lượt, ghi `spins`, `turn_ledger`, `gifts`; COMMIT rồi mới trả kết quả. Gửi SMS sau COMMIT, theo `sms_status`.

## Giữ nguyên API

Đường dẫn và tên trường không đổi. Có ba điểm cần duyệt:

1. **Kết quả trượt:** thể lệ có nhưng `/v1/spin` hiện luôn trả quà. Đề xuất trả `gift` cùng hình dạng với `prizeId: "try_again"`, `code: null`, `expiresAt: null`; không đưa vào `gifts` của session. Giao diện cần nhận diện `try_again`.
2. **Chống cộng lượt trùng:** nhận header tùy chọn `Idempotency-Key` ở `/v1/trigger`. Thiếu header vẫn chạy như cũ nhưng không chống trùng được. Nên yêu cầu My Green gửi mã giao dịch đóng góp.
3. **Ngoài thời gian chương trình:** đề xuất `/v1/spin` trả 409. Mã lỗi mới nên cần thống nhất với giao diện.

Điểm Xanh vẫn thuộc My Green; database này không lưu số dư điểm.

## Kế hoạch

| Ngày | Việc | Xong khi |
|---|---|---|
| 24–25/11 | Duyệt plan, tỷ lệ trúng, nguồn mã; dựng PostgreSQL | Kết nối được từ app |
| 26–27/11 | Migration; `lib/store.js` và chuyển router sang async | 18 test cũ đạt, API không đổi |
| 28–29/11 | Hạn mức, kho, mã; kết quả trượt; công cụ nhập mã CSV | Test quy tắc đạt |
| 30/11 | Test tải và tranh chấp, test restart | Đạt tiêu chí bên dưới |
| 01–02/12 | Staging, backup, khôi phục thử, báo cáo đối soát | Khôi phục thành công |
| 03/12 | Dừng sửa code, nhập mã thật, xóa dữ liệu thử | Kho khớp số mã |
| 05/12 | Go-live | Theo dõi kho và lỗi |

Dữ liệu hiện chỉ ở bộ nhớ và là dữ liệu thử, nên không cần chuyển đổi.

## Tiêu chí nghiệm thu

- 100 request quay đồng thời của user có 1 lượt: đúng một lượt thành công.
- 1.000 user tranh 10 quà: đúng 10 quà, không trùng mã.
- Không user nào vượt 2 cặp vé hoặc 1 voucher mỗi loại.
- Cùng `Idempotency-Key` gửi 10 lần: chỉ cộng một lần.
- Ngắt tiến trình giữa transaction: không mất lượt, không mất mã.
- Đối soát: `users.turns = SUM(turn_ledger.delta)`; `stock_used = COUNT(gifts)`; số mã `granted` = `COUNT(gifts)`.

## Vận hành và bảo mật

- Backup `pg_dump` mã hóa mỗi giờ trong chương trình, lưu ngoài máy chủ. Mất tối đa 1 giờ dữ liệu; nếu không chấp nhận, bật lưu WAL liên tục (PITR) hoặc dùng bản managed.
- User database riêng cho app, không có quyền superuser; thu hồi UPDATE/DELETE trên `turn_ledger`. Mã quà là dữ liệu nhạy cảm: không ghi vào log.
- `DATABASE_URL` nằm trong biến môi trường; `/healthz` kiểm tra thêm kết nối DB.
- Không dùng file PM2 cluster trước khi chuyển hết trạng thái khỏi bộ nhớ.
- **Chặn go-live:** khóa `/token-demo`, đổi `JWT_SECRET` và `MYGREEN_API_KEY`, token phải gắn `userId`. Database không bù được các lỗ hổng này.

## Cần chốt

1. Tỷ lệ trúng từng quà và tỷ lệ trượt.
2. Ai cấp mã, định dạng và thời điểm nhận file; hạn của từng loại mã.
3. Cho phép ba điểm bổ sung API ở trên.
4. Mức mất dữ liệu chấp nhận được (1 giờ hay gần bằng 0).
5. Lưu lượng cao điểm dự kiến, để đặt mục tiêu test tải.
