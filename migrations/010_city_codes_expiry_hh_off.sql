--   * Mã vé tách 2 bộ theo thành phố: mã Hà Nội chỉ phát cho vé Hà Nội, mã TP.HCM chỉ phát cho vé TP.HCM.
--   * Hạn đổi vé theo thành phố: TP.HCM trước 19/12/2026, Hà Nội trước 01/01/2027 (giờ VN).

-- Thành phố + hạn đổi vé của từng ô vé
ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS city text CHECK (city IN ('hn', 'hcm'));
ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS expires_at timestamptz;
UPDATE wheel_slots SET city = 'hn',  expires_at = '2027-01-01T00:00:00+07:00' WHERE kind = 'ticket' AND label LIKE '%Hà Nội%';
UPDATE wheel_slots SET city = 'hcm', expires_at = '2026-12-19T00:00:00+07:00' WHERE kind = 'ticket' AND label LIKE '%Hồ Chí Minh%';

-- Mã vé thuộc thành phố nào (nạp bằng: npm run codes:import -- concert_ticket:hn file.txt)
ALTER TABLE prize_codes ADD COLUMN IF NOT EXISTS city text CHECK (city IN ('hn', 'hcm'));
CREATE INDEX IF NOT EXISTS prize_codes_city_available_idx ON prize_codes (prize_id, city) WHERE status = 'available';

-- Quà vé ghi thành phố (xuất danh sách gửi SMS); vé đã phát trước đó suy từ nhãn
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS city text CHECK (city IN ('hn', 'hcm'));
UPDATE gifts SET city = 'hn'  WHERE prize_id = 'concert_ticket' AND city IS NULL AND label LIKE '%Hà Nội%';
UPDATE gifts SET city = 'hcm' WHERE prize_id = 'concert_ticket' AND city IS NULL AND label LIKE '%Hồ Chí Minh%';
UPDATE gifts g SET expires_at = s.expires_at FROM wheel_slots s
  WHERE g.prize_id = 'concert_ticket' AND s.kind = 'ticket' AND s.city = g.city AND s.expires_at IS NOT NULL;

-- Happy Hour tắt hẳn (API claim cũng trả 410 trừ khi HAPPY_HOUR_ENABLED=1)
UPDATE happy_hour_sessions SET active = false, updated_at = now();
