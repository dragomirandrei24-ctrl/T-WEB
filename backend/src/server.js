import { createApp } from './app.js';
import { initDatabase } from './models/index.js';
import { config } from './config/config.js';

async function startServer() {
  try {
    await initDatabase();
    console.log('[DB] Sequelize database initialized successfully with SQLite.');

    const app = createApp();
    app.listen(config.port, () => {
      console.log(`[HTTP] Marketplace Backend Server running on port ${config.port}`);
      console.log(`[INFO] Environment: ${config.nodeEnv}`);
    });
  } catch (err) {
    console.error('[FATAL] Failed to start backend server:', err);
    process.exit(1);
  }
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}
