// ecosystem.config.js
// PM2 process manager — jalankan dengan: pm2 start ecosystem.config.js
// Install PM2: npm install -g pm2

module.exports = {
  apps: [
    {
      name: 'wos-api',
      script: 'src/server.js',
      instances: 2,             // 2 proses (sesuaikan CPU server)
      exec_mode: 'cluster',
      watch: false,

      // Environment production
      env_production: {
        NODE_ENV: 'production',
        PORT: 3001,
      },

      // Log
      log_file: 'logs/combined.log',
      out_file: 'logs/out.log',
      error_file: 'logs/error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,

      // Auto restart
      max_memory_restart: '500M',
      restart_delay: 3000,
      max_restarts: 10,

      // Graceful shutdown
      kill_timeout: 5000,
      wait_ready: true,
      listen_timeout: 8000,
    },
  ],
};
