module.exports = { apps: [{ name: 'moneyhunter', script: 'server.js', instances: 2, exec_mode: 'cluster', env: { NODE_ENV: 'production', PORT: 8787 }, max_memory_restart: '300M' }] };
