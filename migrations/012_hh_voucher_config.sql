-- 012: bỏ voucher khỏi vòng quay (trả về cấu trúc gốc 8 ô: 2 ô vé + 6 lời chúc), giữ cột icon/prize_id
-- (vẫn dùng cho cấu hình Happy Hour). Voucher chuyển sang config Happy Hour riêng, tách với vé concert —
-- chuẩn bị cho khi HH bật lại: label + icon đổi được qua PATCH /api/admin/happy-hours/vouchers/:id.

DELETE FROM wheel_slots WHERE kind = 'voucher';

CREATE TABLE IF NOT EXISTS happy_hour_vouchers (
  voucher_id   text PRIMARY KEY,
  label        text NOT NULL,
  icon         text,
  prize_id     text NOT NULL REFERENCES prizes(prize_id),
  max_per_user int,
  weight       integer NOT NULL DEFAULT 60 CHECK (weight >= 0),
  active       boolean NOT NULL DEFAULT true
);

INSERT INTO happy_hour_vouchers (voucher_id, label, icon, prize_id, max_per_user, weight, active)
VALUES
  ('green_sm',    '01 Voucher 50.000đ Green SM',    'voucher-greensm',     'voucher_50k',    1, 60, true),
  ('winmart',     '01 Voucher 100.000đ WinMart+',   'voucher-winmart',     'voucher_100k',   1, 60, true),
  ('betransport', '01 Voucher 50.000đ beTransport', 'voucher-betransport', 'voucher_be_50k', 1, 60, true)
ON CONFLICT (voucher_id) DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon,
  prize_id = EXCLUDED.prize_id, max_per_user = EXCLUDED.max_per_user, weight = EXCLUDED.weight, active = EXCLUDED.active;