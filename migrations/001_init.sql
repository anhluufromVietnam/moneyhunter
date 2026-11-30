CREATE TABLE users (
  user_id      text PRIMARY KEY CHECK (btrim(user_id) <> ''),
  turns        int NOT NULL DEFAULT 0 CHECK (turns >= 0),
  total_earned int NOT NULL DEFAULT 0 CHECK (total_earned >= 0),
  total_spent  int NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prizes (
  prize_id     text PRIMARY KEY,
  label        text NOT NULL,
  code_prefix  text,
  weight       int NOT NULL CHECK (weight >= 0),
  stock_total  int CHECK (stock_total >= 0),
  stock_used   int NOT NULL DEFAULT 0 CHECK (stock_used >= 0),
  max_per_user int CHECK (max_per_user >= 0),
  is_win       boolean NOT NULL DEFAULT true,
  active       boolean NOT NULL DEFAULT true,
  expires_at   timestamptz,
  CHECK (stock_total IS NULL OR stock_used <= stock_total),
  CHECK (NOT is_win OR (stock_total IS NOT NULL AND max_per_user IS NOT NULL AND expires_at IS NOT NULL AND code_prefix IS NOT NULL))
);

CREATE TABLE spins (
  spin_id    text PRIMARY KEY,
  user_id    text NOT NULL REFERENCES users,
  prize_id   text NOT NULL REFERENCES prizes,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE turn_ledger (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users,
  type        text NOT NULL CHECK (type IN ('trigger', 'spin', 'adjust', 'seed')),
  delta       int NOT NULL CHECK (delta <> 0 OR type = 'adjust'),
  turns_after int NOT NULL CHECK (turns_after >= 0),
  source      text,
  partner_id  text,
  request_key text,
  spin_id     text UNIQUE REFERENCES spins,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, request_key),
  CHECK (request_key IS NULL OR partner_id IS NOT NULL),
  CHECK ((type = 'spin') = (spin_id IS NOT NULL))
);

CREATE TABLE prize_codes (
  code       text PRIMARY KEY CHECK (btrim(code) <> ''),
  prize_id   text NOT NULL REFERENCES prizes,
  status     text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'granted', 'void')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prize_id, code)
);

CREATE TABLE gifts (
  gift_id    text PRIMARY KEY,
  spin_id    text NOT NULL UNIQUE REFERENCES spins,
  user_id    text NOT NULL REFERENCES users,
  prize_id   text NOT NULL REFERENCES prizes,
  label      text NOT NULL,
  code       text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  sms_status text NOT NULL DEFAULT 'not_required' CHECK (sms_status IN ('not_required', 'pending', 'sent', 'failed')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (prize_id, code) REFERENCES prize_codes (prize_id, code)
);

CREATE INDEX ON turn_ledger (user_id, id);
CREATE INDEX ON spins (user_id, created_at);
CREATE INDEX ON gifts (user_id, granted_at);
CREATE INDEX ON prize_codes (prize_id) WHERE status = 'available';

CREATE FUNCTION forbid_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'turn_ledger is append-only'; END $$;
CREATE TRIGGER turn_ledger_append_only BEFORE UPDATE OR DELETE ON turn_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();

-- Trọng số giữ như lib/books.js; try_again = 0 nên chỉ ra khi quà được chọn đã hết hoặc khách đã chạm trần.
INSERT INTO prizes (prize_id, label, code_prefix, weight, stock_total, max_per_user, is_win, expires_at) VALUES
  ('concert_ticket', '01 cặp vé Concert Sao Nhập Ngũ 2026', 'MG-SNN', 15, 500, 2, true, '2026-12-15T00:00:00Z'),
  ('voucher_50k',    '01 Voucher 50.000đ Green SM',         'MG-GSM', 30, 100, 1, true, '2026-12-15T00:00:00Z'),
  ('voucher_100k',   '01 Voucher 100.000đ WinMart',         'MG-WM',  30, 100, 1, true, '2026-12-15T00:00:00Z'),
  ('voucher_be_50k', '01 Voucher 50.000đ beTransport',      'MG-BE',  25, 100, 1, true, '2026-12-15T00:00:00Z'),
  ('try_again',      'Chúc bạn may mắn lần sau',            NULL,      0, NULL, NULL, false, NULL);
