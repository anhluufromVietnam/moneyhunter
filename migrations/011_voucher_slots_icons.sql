-- 011: Ô voucher tách riêng với vé concert trên vòng quay + icon theo ô + trả kho đã dùng về 0.
-- Sau reset dữ liệu 04/12/2026 (users/spins/gifts/ledger/tokens = 0), các bộ đếm kho còn sót:
--   * wheel_slots.stock_used ô vé: 18 (HCM) + 40 (HN) = 58 lượt
--   * prizes.stock_used vé concert: 61
-- Đưa cả hai về 0 để kho vé tính lại từ đầu.

UPDATE wheel_slots SET stock_used = 0 WHERE kind = 'ticket';
UPDATE prizes SET stock_used = 0 WHERE prize_id = 'concert_ticket';

-- Nới vòng quay 8 ô -> 12 ô (0..11), thêm loại ô 'voucher' và ánh xạ prize theo ô.
ALTER TABLE wheel_slots DROP CONSTRAINT wheel_slots_position_check;
ALTER TABLE wheel_slots ADD CONSTRAINT wheel_slots_position_check CHECK (position BETWEEN 0 AND 11);
ALTER TABLE wheel_slots DROP CONSTRAINT wheel_slots_kind_check;
ALTER TABLE wheel_slots ADD CONSTRAINT wheel_slots_kind_check CHECK (kind IN ('ticket', 'blessing', 'voucher'));

ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS icon text;
ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS prize_id text REFERENCES prizes(prize_id);

-- 3 ô voucher (label + icon đổi được qua PATCH /api/admin/wheel/slots/:position; stock ô mirror prizes).
INSERT INTO wheel_slots (position, kind, label, icon, prize_id, weight, stock_total, stock_used)
VALUES
  (8,  'voucher', '01 Voucher 50.000đ Green SM',    'voucher-greensm',     'voucher_50k',    60, 100, 0),
  (9,  'voucher', '01 Voucher 100.000đ WinMart+', 'voucher-winmart',     'voucher_100k',   60, 100, 0),
  (10, 'voucher', '01 Voucher 50.000đ beTransport', 'voucher-betransport', 'voucher_be_50k', 60, 100, 0)
ON CONFLICT (position) DO UPDATE SET kind = EXCLUDED.kind, label = EXCLUDED.label, icon = EXCLUDED.icon,
  prize_id = EXCLUDED.prize_id, weight = EXCLUDED.weight, stock_total = EXCLUDED.stock_total, stock_used = EXCLUDED.stock_used;

-- Tỷ lệ trúng voucher theo win_rate riêng của từng prize (mặc định 1% như vé; chỉnh bằng SQL khi cần).
UPDATE prizes SET win_rate = 0.01 WHERE prize_id IN ('voucher_50k', 'voucher_100k', 'voucher_be_50k') AND win_rate IS NULL;