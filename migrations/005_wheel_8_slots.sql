-- Vòng quay thiết kế mới: 8 ô chia đều (vẽ bằng SVG trong wheel.html). Ô 0 (trên) = vé TP. Hồ Chí Minh, ô 4 (dưới) = vé Hà Nội,
-- 6 ô còn lại là lời chúc. Nhãn ô vé có địa điểm để màn trúng thưởng / Quà của tôi phân biệt hai loại vé.
DELETE FROM wheel_slots WHERE position > 7;
ALTER TABLE wheel_slots DROP CONSTRAINT IF EXISTS wheel_slots_position_check;
ALTER TABLE wheel_slots ADD CONSTRAINT wheel_slots_position_check CHECK (position BETWEEN 0 AND 7);
INSERT INTO wheel_slots (position, kind, label, blessing_id, weight) VALUES
  (0, 'ticket',   '01 cặp vé Concert Sao Nhập Ngũ 2026 tại TP. Hồ Chí Minh', NULL, 100),
  (1, 'blessing', 'Chúc bạn một ngày xanh và nhiều năng lượng!', 'blessing_1', 100),
  (2, 'blessing', 'Cảm ơn bạn đã đồng hành cùng dự án xanh!',    'blessing_2', 100),
  (3, 'blessing', 'Chúc bạn may mắn ở lượt quay tiếp theo!',     'blessing_3', 100),
  (4, 'ticket',   '01 cặp vé Concert Sao Nhập Ngũ 2026 tại Hà Nội', NULL, 100),
  (5, 'blessing', 'Mỗi hành động xanh đều đáng trân trọng!',     'blessing_4', 100),
  (6, 'blessing', 'Chúc bạn và gia đình luôn khỏe, luôn xanh!',  'blessing_5', 100),
  (7, 'blessing', 'Cảm ơn bạn đã chọn sống xanh hôm nay!',       'blessing_6', 100)
ON CONFLICT (position) DO UPDATE SET kind = EXCLUDED.kind, label = EXCLUDED.label, blessing_id = EXCLUDED.blessing_id;
