// Chọn nơi lưu: có DATABASE_URL -> PostgreSQL; không có -> bộ nhớ (chỉ cho dev, không có hạn mức/kho).
if (process.env.DATABASE_URL) {
  module.exports = require('./store-pg').createStore(process.env.DATABASE_URL);
} else if (process.env.NODE_ENV === 'production') {
  throw new Error('DATABASE_URL is required in production');
} else {
  module.exports = { ...require('./books'), ping: async () => {}, seedDemo: async () => {}, close: async () => {} };
}
