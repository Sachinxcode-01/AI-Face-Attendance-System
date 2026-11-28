'use strict';

const { env } = require('./env');

const defaultOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'https://ai-face-attendance-beta.vercel.app',
  'https://ai-face-attendance-system-portal.vercel.app',
];

const parsedOrigins = env.corsOrigins
  ? env.corsOrigins.split(',').map((o) => o.trim()).filter(Boolean)
  : [];

const allowedOrigins = Array.from(new Set([...defaultOrigins, ...parsedOrigins]));

const appConfig = {
  serviceName: 'smartface-node-api',
  version: '2.0.0',
  port: env.port,
  allowedOrigins,
  timeouts: {
    requestMs: 30000,
    headersMs: 35000,
    keepAliveMs: 65000,
    shutdownGraceMs: 10000,
  },
  pagination: {
    defaultLimit: 50,
    maxLimit: 200,
  },
};

module.exports = appConfig;
