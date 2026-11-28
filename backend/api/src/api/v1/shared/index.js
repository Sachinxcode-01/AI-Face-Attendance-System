'use strict';

const express = require('express');
const router = express.Router();
const { env } = require('../../../config/env');

// AI monitoring endpoint
router.get('/ai/status', async (req, res) => {
  try {
    const resp = await fetch(`${env.aiServiceUrl}/ready`);
    const data = await resp.json();
    res.json({
      success: true,
      service: 'SmartFace AI Pro',
      engine: 'InsightFace ArcFace (buffalo_l)',
      modelVersion: 'ArcFace-512D',
      status: resp.ok ? 'healthy' : 'degraded',
      details: data,
    });
  } catch (err) {
    res.json({
      success: false,
      service: 'SmartFace AI Pro',
      status: 'offline',
      error: err.message,
    });
  }
});

module.exports = router;
