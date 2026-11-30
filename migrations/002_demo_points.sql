-- Điểm Xanh giả lập để demo. Điểm thật do My Green quản lý; production không dùng bảng này.
CREATE TABLE demo_points (
  user_id text PRIMARY KEY REFERENCES users,
  points  int NOT NULL CHECK (points >= 0)
);
