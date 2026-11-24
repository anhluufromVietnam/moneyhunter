// Nạp .env (không commit) nếu có; biến môi trường sẵn có được ưu tiên.
const path = require('path');
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
