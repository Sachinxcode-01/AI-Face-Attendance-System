'use strict';

const { WebSocketServer } = require('ws');
const notificationService = require('../../services/notificationService');
const { authenticateWebSocketUpgrade } = require('./websocket.auth');

function createWebSocketGateway(server) {
  const wss = new WebSocketServer({ noServer: true });

  // Heartbeat to detect and clean up dead client connections
  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) {
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);
  if (heartbeatInterval.unref) heartbeatInterval.unref();

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws, req, channelKey) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    console.log(`[WS] Connection established for user: ${channelKey}`);
    notificationService.registerConnection(channelKey, ws);

    ws.on('close', () => {
      console.log(`[WS] Connection closed for user: ${channelKey}`);
      notificationService.removeConnection(channelKey, ws);
    });

    ws.on('error', (error) => {
      console.error(`[WS] Error on connection for user: ${channelKey}`, error);
      notificationService.removeConnection(channelKey, ws);
    });

    ws.on('message', (message) => {
      try {
        const text = String(message || '').trim();
        if (text === 'ping') {
          ws.send('pong');
        }
      } catch (_) {
        // Ignore malformed control frames
      }
    });
  });

  server.on('upgrade', async (request, socket, head) => {
    try {
      const auth = await authenticateWebSocketUpgrade(request);
      if (!auth.ok) {
        const statusText = auth.status === 404 ? 'Not Found' : auth.status === 403 ? 'Forbidden' : 'Unauthorized';
        socket.write(`HTTP/1.1 ${auth.status} ${statusText}\r\n\r\n${auth.reason || ''}`);
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        if (auth.pathname === '/ws/live-logs') {
          ws._collegeId = auth.collegeId;
          ws._isSuperAdmin = auth.isSuperAdmin;
        }
        wss.emit('connection', ws, request, auth.channelKey);
      });
    } catch (err) {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  });

  return wss;
}

module.exports = { createWebSocketGateway };
