-- Loyalty Green: lưu donate_points kèm trigger + token deeplink dùng 1 lần (chỉ lưu hash).
ALTER TABLE turn_ledger ADD COLUMN IF NOT EXISTS donate_points int CHECK (donate_points IS NULL OR donate_points >= 0);

CREATE TABLE IF NOT EXISTS deeplink_tokens (
  token_hash text PRIMARY KEY,
  account_id text NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS deeplink_tokens_account_idx ON deeplink_tokens (account_id, created_at DESC);
