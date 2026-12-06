'use strict';

const http = require('http');
const appConfig = require('./config/app.config');
const { connectDB, disconnectDB } = require('./infrastructure/database');
const cache = require('./infrastructure/cache');
const queueManager = require('./infrastructure/queues');
const { createWebSocketGateway } = require('./infrastructure/websocket/websocket.server');
const { initScheduledJobs } = require('./jobs');
const { startKeepAlive } = require('./jobs/keepAlive');
const { initAdminInterconnectionListeners } = require('./modules/admin/interconnection.service');

function startServer(app) {
  connectDB();
  initAdminInterconnectionListeners();
  initScheduledJobs();
  const keepAlive = startKeepAlive();

  const server = http.createServer(app);
  server.requestTimeout = appConfig.timeouts.requestMs;
  server.headersTimeout = appConfig.timeouts.headersMs;
  server.keepAliveTimeout = appConfig.timeouts.keepAliveMs;

  const wss = createWebSocketGateway(server);

  const PORT = appConfig.port;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 SmartFace Node.js Server listening on port ${PORT}`);
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n🛑 Received ${signal}. Initiating graceful shutdown...`);
    keepAlive.stop();

    wss.close(() => {
      console.log('✅ WebSocket server closed.');
    });

    server.close(async () => {
      console.log('✅ HTTP server closed.');
      try {
        await queueManager.shutdown(4000);
        await cache.shutdown();
        await disconnectDB();
        console.log('✅ MongoDB, cache, and queues disconnected.');
      } catch (err) {
        console.error('Error during graceful shutdown cleanup:', err);
      }
      process.exit(0);
    });

    const forceTimer = setTimeout(() => {
      console.error('⚠️ Forced shutdown after 10s timeout.');
      process.exit(1);
    }, appConfig.timeouts.shutdownGraceMs);
    if (forceTimer.unref) forceTimer.unref();
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    console.warn('⚠️ [Process] Unhandled Rejection:', reason);
  });

  process.on('uncaughtException', (err) => {
    console.error('💥 [Process] Uncaught Exception:', err);
  });

  return { server, wss };
}

if (require.main === module) {
  const app = require('./app');
  startServer(app);
}

module.exports = { startServer };
