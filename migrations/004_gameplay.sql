-- Gameplay mới: vòng quay 12 ô (chỉ Vé + Lời chúc) + Happy Hour + quà của tôi.
-- Vé dùng lại prizes/prize_codes hiện có (concert_ticket = kho vé, có mã thật).
-- Điểm Xanh của user = tổng donate_points đã ghi qua trigger (turn_ledger) + demo_points (giả lập local).

CREATE TABLE IF NOT EXISTS wheel_slots (
  position    int PRIMARY KEY CHECK (position BETWEEN 0 AND 11),
  kind        text NOT NULL CHECK (kind IN ('ticket', 'blessing')),
  label       text NOT NULL,
  blessing_id text,
  weight      int NOT NULL DEFAULT 100 CHECK (weight >= 0)
);

CREATE TABLE IF NOT EXISTS happy_hour_sessions (
  session_id      text PRIMARY KEY,
  name            text NOT NULL,
  start_time      text NOT NULL,
  end_time        text NOT NULL,
  quota           int NOT NULL CHECK (quota >= 0),
  min_green_points int NOT NULL CHECK (min_green_points >= 0),
  cost_turns      int NOT NULL CHECK (cost_turns > 0),
  voucher_label   text NOT NULL,
  voucher_amount  text,
  code_prefix     text NOT NULL DEFAULT 'MH-HH',
  active          boolean NOT NULL DEFAULT true,
  applies_on      text NOT NULL DEFAULT 'daily' CHECK (applies_on IN ('daily')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (start_time < end_time)
);

CREATE TABLE IF NOT EXISTS happy_hour_claims (
  claim_id   text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users,
  session_id text NOT NULL REFERENCES happy_hour_sessions,
  claim_date date NOT NULL,
  code       text,
  status     text NOT NULL DEFAULT 'granted' CHECK (status IN ('granted', 'used', 'revoked')),
  cost_turns int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, session_id, claim_date)
);
CREATE INDEX IF NOT EXISTS hh_claims_session_date_idx ON happy_hour_claims (session_id, claim_date, status);
CREATE INDEX IF NOT EXISTS hh_claims_user_idx ON happy_hour_claims (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS happy_hour_codes (
  code       text PRIMARY KEY CHECK (btrim(code) <> ''),
  session_id text REFERENCES happy_hour_sessions,
  status     text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'granted', 'void')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hh_codes_available_idx ON happy_hour_codes (session_id) WHERE status = 'available';

-- 12 ô: 2 ô vé + 10 ô lời chúc (trọng số theo ô; ô vé hết kho tự thành lời chúc khi quay)
INSERT INTO wheel_slots (position, kind, label, blessing_id, weight) VALUES
  (0,  'ticket',   '01 cặp vé Concert Sao Nhập Ngũ 2026', NULL,       100),
  (1,  'blessing', 'Chúc bạn một ngày xanh và nhiều năng lượng!', 'blessing_1', 100),
  (2,  'blessing', 'Cảm ơn bạn đã đồng hành cùng dự án xanh!',   'blessing_2', 100),
  (3,  'blessing', 'Chúc bạn may mắn ở lượt quay tiếp theo!',    'blessing_3', 100),
  (4,  'blessing', 'Mỗi hành động xanh đều đáng trân trọng!',    'blessing_4', 100),
  (5,  'ticket',   '01 cặp vé Concert Sao Nhập Ngũ 2026', NULL,       100),
  (6,  'blessing', 'Chúc bạn và gia đình luôn khỏe, luôn xanh!', 'blessing_5', 100),
  (7,  'blessing', 'Điểm Xanh của bạn đang lan tỏa điều tốt!',   'blessing_6', 100),
  (8,  'blessing', 'Chúc bạn săn được quà xịn vào Happy Hour!',  'blessing_7', 100),
  (9,  'blessing', 'Giữ vững thói quen xanh mỗi ngày nhé!',      'blessing_8', 100),
  (10, 'blessing', 'Chúc bạn một chuyến đi xanh thật vui!',       'blessing_9', 100),
  (11, 'blessing', 'Cảm ơn bạn đã chọn sống xanh hôm nay!',      'blessing_10', 100)
ON CONFLICT (position) DO NOTHING;

-- Happy Hour mặc định theo thể lệ: sáng 10h-11h (từ 100 Điểm Xanh, 1 lượt), chiều 15h-16h (trên 200 Điểm Xanh, 2 lượt)
INSERT INTO happy_hour_sessions (session_id, name, start_time, end_time, quota, min_green_points, cost_turns, voucher_label, voucher_amount, code_prefix) VALUES
  ('hh_morning',   'Happy Hour buổi sáng', '10:00', '11:00', 50, 100, 1, 'Voucher Happy Hour', '50.000đ', 'MH-HHS'),
  ('hh_afternoon', 'Happy Hour buổi chiều', '15:00', '16:00', 50, 200, 2, 'Voucher Happy Hour', '50.000đ', 'MH-HHC')
ON CONFLICT (session_id) DO NOTHING;
