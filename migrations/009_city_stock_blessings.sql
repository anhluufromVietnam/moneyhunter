-- Kho vé theo thành phố: Hà Nội 270 cặp, TP. Hồ Chí Minh 130 cặp (tổng 400 = kho chung prizes.concert_ticket).
-- Kho đặt trên ô vé của vòng quay; số đã phát lấy theo số quà vé đã có của từng thành phố.
ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS stock_total int CHECK (stock_total >= 0);
ALTER TABLE wheel_slots ADD COLUMN IF NOT EXISTS stock_used int NOT NULL DEFAULT 0 CHECK (stock_used >= 0);
UPDATE wheel_slots SET stock_total = 270,
  stock_used = (SELECT count(*) FROM gifts WHERE prize_id = 'concert_ticket' AND label LIKE '%Hà Nội%')
  WHERE kind = 'ticket' AND label LIKE '%Hà Nội%';
UPDATE wheel_slots SET stock_total = 130,
  stock_used = (SELECT count(*) FROM gifts WHERE prize_id = 'concert_ticket' AND label LIKE '%Hồ Chí Minh%')
  WHERE kind = 'ticket' AND label LIKE '%Hồ Chí Minh%';

-- Lời chúc mới (file "Tổng hợp sửa thông tin text", mục III)
UPDATE wheel_slots SET label = 'Chúc bạn luôn có những hành trình xanh đáng nhớ!' WHERE position = 1 AND kind = 'blessing';
UPDATE wheel_slots SET label = 'Cảm ơn bạn đã chọn sống xanh hôm nay cùng My Green!' WHERE position = 2 AND kind = 'blessing';
UPDATE wheel_slots SET label = 'Hành trình xanh vẫn tiếp tục, hẹn bạn ở lượt quay sau!' WHERE position = 3 AND kind = 'blessing';
UPDATE wheel_slots SET label = 'Chúc bạn "chốt đơn" thành công cả vé concert lẫn thói quen sống xanh mỗi ngày ở lượt quay sau!' WHERE position = 5 AND kind = 'blessing';
UPDATE wheel_slots SET label = 'Chúc bạn luôn giữ được thói quen sống xanh mỗi ngày!' WHERE position = 6 AND kind = 'blessing';
UPDATE wheel_slots SET label = 'Cảm ơn bạn đã góp Điểm Xanh cho cộng đồng!' WHERE position = 7 AND kind = 'blessing';
