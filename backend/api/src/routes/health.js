'use strict';

const express = require('express');
const router = express.Router();
const { getDatabaseHealth } = require('../infrastructure/database');
const { env } = require('../config/env');

// GET /health - General health
    router.get('/', async (req, res) => {
      const db = await getDatabaseHealth();
      const emailConfigured = Boolean(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY);
      const isHealthy = db.connected;

      res.status(isHealthy ? 200 : 503).json({
        success: isHealthy,
        status: isHealthy ? 'ok' : 'degraded',
        message: isHealthy ? 'Server running' : 'Database connection issue',
        database: db.state,
        email_service: {
          provider: env.emailProvider,
          status: emailConfigured ? 'operational' : 'degraded',
          domain: 'smartface.pro',
        },
        version: '2.0.0',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      });
    });

        // GET /health/live & /health/liveness - Liveness probe
        router.get(['/live', '/liveness'], (req, res) => {
          res.json({ status: 'live', uptime: process.uptime() });
        });

        // GET /health/ready & /health/readiness - Readiness check
        router.get(['/ready', '/readiness'], async (req, res) => {
          const db = await getDatabaseHealth();
          if (!db.connected) {
            return res.status(503).json({ status: 'not_ready', database: db.state });
          }
          return res.json({ status: 'ready', database: 'connected' });
        });

        // GET /health/database
router.get('/database', async (req, res) => {
              const db = await getDatabaseHealth();
              res.status(db.connected ? 200 : 503).json({
                status: db.connected ? 'ok' : 'degraded',
                state: db.state,
              });
            });

            // GET /health/ai
            router.get('/ai', async (req, res) => {
              try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 3000);
                const resp = await fetch(`${env.aiServiceUrl}/health`, { signal: controller.signal });
                clearTimeout(timeout);
                if (resp.ok) {
                  return res.json({ status: 'ok', ai_service: 'connected' });
                }
                return res.status(503).json({ status: 'degraded', ai_service: 'unhealthy' });
              } catch (err) {
                return res.status(503).json({ status: 'offline', error: 'AI service unavailable' });
              }
            });

            module.exports = router;
