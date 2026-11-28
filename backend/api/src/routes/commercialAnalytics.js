'use strict';

const express = require('express');
const router = express.Router();
const CommercialAnalyticsService = require('../services/commercialAnalyticsService');
const { authenticate, requireRole } = require('../middleware/auth');
const reportInternalError = require('../utils/httpError');

  router.use(authenticate, requireRole(['super_admin']));

  // GET /commercial/metrics
  router.get('/metrics', async (req, res) => {
    try {
      const metrics = await CommercialAnalyticsService.getExecutiveMetrics();
      res.json({ success: true, commercialMetrics: metrics });
    } catch (err) {
      reportInternalError(res, err, 'Commercial:GetMetrics');
    }
  });

    // GET /commercial/pipeline
    router.get('/pipeline', (req, res) => {
      try {
        const pipeline = CommercialAnalyticsService.getSalesPipeline();
        res.json({ success: true, pipeline });
      } catch (err) {
        reportInternalError(res, err, 'Commercial:GetPipeline');
      }
    });

      // GET /commercial/forecast
      router.get('/forecast', async (req, res) => {
        try {
          const forecast = await CommercialAnalyticsService.getRevenueForecast();
          res.json({ success: true, forecast });
        } catch (err) {
          reportInternalError(res, err, 'Commercial:GetForecast');
        }
      });

      module.exports = router;
