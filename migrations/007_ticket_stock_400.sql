-- Kho vé: tổng 400 cặp vé concert Sao Nhập Ngũ (Hà Nội 270 + TP. Hồ Chí Minh 130, tách kho ở migration 009).
-- Chỉ đổi khi kho đang là giá trị mặc định 500 (chưa ai chỉnh tay) và số vé đã phát chưa vượt 400.
UPDATE prizes SET stock_total = 400
WHERE prize_id = 'concert_ticket' AND stock_total = 500 AND stock_used <= 400;
