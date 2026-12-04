// Chọn nơi lưu: có DATABASE_URL -> PostgreSQL; không có -> bộ nhớ (chỉ cho dev, không có hạn mức/kho).
if (process.env.DATABASE_URL) {
  module.exports = require('./store-pg').createStore(process.env.DATABASE_URL, { max: Number(process.env.DB_POOL_MAX) || 20 });
} else if (process.env.NODE_ENV === 'production') {
  throw new Error('DATABASE_URL is required in production');
} else {
  const books = require('./books');
  const points = new Map([['USR_001', 500], ['USR_002', 150]]); // Điểm Xanh giả lập
  const getDemoPoints = async (userId) => points.get(userId) || 0;
  const demoContribute = async (userId, n) => {
    const left = (points.get(userId) || 0) - n;
    if (!books.getUser(userId)) return { error: 'user not found', status: 404 };
    if (left < 0) return { error: 'not enough points', status: 409 };
    points.set(userId, left);
    return { points: left, availableTurns: books.triggerAddTurn(userId, 1, 'demo-contribute').availableTurns };
  };
  module.exports = { ...books, getDemoPoints, demoContribute, listPrizes: async () => [], ping: async () => {}, seedDemo: async () => {}, close: async () => {},
    getWheel: books.getWheel.bind(books), updateWheelSlot: books.updateWheelSlot.bind(books),
    listHappyHours: books.listHappyHours.bind(books), createHappyHour: books.createHappyHour.bind(books), updateHappyHour: books.updateHappyHour.bind(books), deleteHappyHour: books.deleteHappyHour.bind(books),
    addHappyHourCodes: books.addHappyHourCodes.bind(books), listHappyHourCodes: books.listHappyHourCodes.bind(books), getUserGreenPoints: books.getUserGreenPoints.bind(books),
    claimHappyHour: books.claimHappyHour.bind(books), listUserGifts: books.listUserGifts.bind(books), setGiftStatus: books.setGiftStatus.bind(books), adminGiftStatus: books.adminGiftStatus.bind(books),
    listTicketWinners: books.listTicketWinners.bind(books), setTicketSmsStatus: books.setTicketSmsStatus.bind(books) };
}
