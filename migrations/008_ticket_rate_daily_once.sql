-- Luật phát vé concert (thay cho chọn ô theo trọng số):
--   * Mỗi lượt quay có win_rate = 1% trúng vé (trúng -> kim dừng ở ô vé, không trúng -> ô lời chúc).
--   * Mỗi ngày (giờ Việt Nam) phát tối đa daily_limit = 50 cặp.
--   * Mỗi khách chỉ trúng 1 lần (max_per_user = 1); đã trúng thì không bao giờ dừng ở ô vé nữa.
-- Đổi số sau này chỉ cần UPDATE prizes, không phải sửa code.
ALTER TABLE prizes ADD COLUMN IF NOT EXISTS win_rate numeric(7, 6) CHECK (win_rate >= 0 AND win_rate <= 1);
ALTER TABLE prizes ADD COLUMN IF NOT EXISTS daily_limit int CHECK (daily_limit >= 0);
UPDATE prizes SET win_rate = 0.01, daily_limit = 50, max_per_user = 1 WHERE prize_id = 'concert_ticket';
-- Đếm nhanh số vé đã phát trong ngày
CREATE INDEX IF NOT EXISTS gifts_prize_granted_idx ON gifts (prize_id, granted_at);
