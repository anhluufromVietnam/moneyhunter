// Kiểm tra cấu hình bắt buộc khi chạy production (NODE_ENV=production, pm2 ecosystem.config.js đặt sẵn).
// Thiếu secret/key hoặc còn dùng giá trị mẫu thì server KHÔNG khởi động, thay vì lặng lẽ dùng giá trị mặc định
// nằm trong source (ai có source cũng giả được đối tác / admin).
const isProd = (env = process.env) => env.NODE_ENV === 'production';

// Các giá trị mẫu từng xuất hiện trong source, .env.example, docs
const PLACEHOLDERS = new Set([
  'dev-only-change-me', 'mygreen_api_key_test', 'change-me-dev-only', 'change-me-partner-key',
  'change-me-admin-password', 'change-me', 'secret', 'password', 'admin',
]);

function productionConfigProblems(env = process.env) {
  if (!isProd(env)) return [];
  const problems = [];
  const need = (key, minLen) => {
    const v = env[key];
    if (!v) problems.push(`${key} is required`);
    else if (PLACEHOLDERS.has(v) || /^change-me/i.test(v)) problems.push(`${key} still uses a placeholder value`);
    else if (minLen && v.length < minLen) problems.push(`${key} must be at least ${minLen} characters`);
  };
  need('DATABASE_URL');
  need('JWT_SECRET', 32);
  need('PARTNER_API_KEY', 24);
  need('ADMIN_PASSWORD', 12);
  for (const key of ['ADMIN_SESSION_SECRET', 'MYGREEN_API_KEY', 'LOYALTY_GREEN_API_KEY']) {
    if (env[key] && (PLACEHOLDERS.has(env[key]) || /^change-me/i.test(env[key]))) problems.push(`${key} still uses a placeholder value`);
  }
  // Chỉ phát mã vé thật đã nạp trước (npm run codes:import); không tự sinh mã ở production
  if ((env.PRIZE_CODE_MODE || 'generate') !== 'pool') problems.push("PRIZE_CODE_MODE must be 'pool' in production (real ticket codes only)");
  return problems;
}

module.exports = { isProd, productionConfigProblems, PLACEHOLDERS };
