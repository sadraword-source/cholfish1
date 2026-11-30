const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'cavero-api',
      cwd: path.join(__dirname, 'server'),
      script: path.join(__dirname, 'server', 'dist', 'index.js'),
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
      },
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
