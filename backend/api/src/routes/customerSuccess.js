'use strict';

const express = require('express');
const router = express.Router();
const CustomerSuccessService = require('../services/customerSuccessService');
const SystemAuditLog = require('../models/SystemAuditLog');
const { authenticate, requireRole } = require('../middleware/auth');
const reportInternalError = require('../utils/httpError');

  router.use(authenticate, requireRole(['super_admin']));

  // GET /customer-success/overview
  router.get('/overview', async (req, res) => {
    try {
      const overview = await CustomerSuccessService.getPortfolioOverview();
      res.json({ success: true, customerSuccess: overview });
    } catch (err) {
      reportInternalError(res, err, 'CustomerSuccess:GetOverview');
    }
  });

    // GET /customer-success/institution/:code
    router.get('/institution/:code', async (req, res) => {
      try {
        const scorecard = await CustomerSuccessService.getInstitutionScorecard(req.params.code);
        res.json({ success: true, scorecard });
      } catch (err) {
        if (err.isOperational) {
          return res.status(err.status).json({ success: false, detail: err.message });
        }
        reportInternalError(res, err, 'CustomerSuccess:GetScorecard');
      }
    });

      // POST /customer-success/intervention
      router.post('/intervention', async (req, res) => {
        try {
          const { collegeCode, interventionType, notes, targetDate } = req.body;
          if (!collegeCode) {
            return res.status(400).json({ success: false, detail: 'collegeCode is required' });
          }

          const logEntry = {
            interventionId: `cs_int_${Date.now()}`,
            collegeCode: String(collegeCode).toUpperCase(),
            interventionType: interventionType || 'Proactive Health Check',
            notes: notes || 'Scheduled executive alignment call.',
            targetDate: targetDate || new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      created_by: req.userEmail,
            status: 'scheduled',
          };

            await SystemAuditLog.create({
              actor_email: req.userEmail,
              actor_role: req.userRole,
              action: 'CUSTOMER_SUCCESS_INTERVENTION',
              resource: logEntry.collegeCode,
              details: logEntry,
            }).catch(() => { });

            res.status(201).json({
              success: true,
      message: 'Customer success intervention logged.',
              intervention: logEntry,
            });
          } catch (err) {
            reportInternalError(res, err, 'CustomerSuccess:LogIntervention');
          }
        });

      module.exports = router;
