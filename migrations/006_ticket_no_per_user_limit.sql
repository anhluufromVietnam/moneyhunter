-- Thể lệ mới: "Không giới hạn số lần quay và số lần trúng thưởng" -> bỏ giới hạn max_per_user = 2 của vé concert.
-- max_per_user NULL nghĩa là không giới hạn mỗi người (vẫn giới hạn bởi kho vé stock_total và mã vé còn lại).
-- Ràng buộc cũ bắt prize trúng thưởng phải có max_per_user; đổi thành không bắt buộc.
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'prizes'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%max_per_user IS NOT NULL%'
  LOOP
    EXECUTE format('ALTER TABLE prizes DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE prizes ADD CONSTRAINT prizes_win_fields_check
  CHECK (NOT is_win OR (stock_total IS NOT NULL AND expires_at IS NOT NULL AND code_prefix IS NOT NULL));
UPDATE prizes SET max_per_user = NULL WHERE prize_id = 'concert_ticket';
