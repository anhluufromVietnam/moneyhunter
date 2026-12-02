-- Thể lệ: tổng 400 cặp vé concert Sao Nhập Ngũ (225 cặp Hà Nội + 175 cặp TP. Hồ Chí Minh).
-- Chỉ đổi khi kho đang là giá trị mặc định 500 (chưa ai chỉnh tay) và số vé đã phát chưa vượt 400.
UPDATE prizes SET stock_total = 400
WHERE prize_id = 'concert_ticket' AND stock_total = 500 AND stock_used <= 400;
