'use strict';

const express = require('express');
const router = express.Router();
const BillingService = require('../services/billingService');
const College = require('../models/College');
const { authenticate, requireRole } = require('../middleware/auth');
const { resolveAdminTenant } = require('../utils/tenantScope');
const reportInternalError = require('../utils/httpError');

async function resolveScopedCollegeCode(req, requestedCode) {
  const tenant = await resolveAdminTenant(req);
  if (tenant.isSuperAdmin) {
    return requestedCode ? String(requestedCode).trim().toUpperCase() : (tenant.collegeCode || null);
  }
  // Non-super_admin cannot query or mutate another institution's billing
  return tenant.collegeCode ? tenant.collegeCode.toUpperCase() : null;
}

// GET /billing/plans
router.get('/plans', (req, res) => {
  try {
    const plans = BillingService.getPlans();
    res.json({ success: true, count: plans.length, plans });
  } catch (err) {
    reportInternalError(res, err, 'Billing:GetPlans');
  }
});

// POST /billing/quote
router.post('/quote', (req, res) => {
  try {
    const { planId, studentCount, currency, billingCycle } = req.body;
    const quote = BillingService.calculateQuote({ planId, studentCount, currency, billingCycle });
    res.json({ success: true, quote });
  } catch (err) {
    reportInternalError(res, err, 'Billing:CalculateQuote');
  }
});

// GET /billing/subscription
router.get('/subscription', authenticate, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const targetCode = await resolveScopedCollegeCode(req, req.query.collegeCode);
    if (!targetCode) {
      return res.status(400).json({ success: false, detail: 'College code is required' });
    }

    const college = await College.findOne({ code: targetCode }).lean();
    if (!college) {
      return res.status(404).json({ success: false, detail: 'College not found' });
    }

    const subscription = college.subscription || {};
    res.json({
      success: true,
      college: college.name,
      collegeCode: college.code,
      billingConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      subscription: {
        plan: subscription.plan || 'pilot',
        status: subscription.status || 'trialing',
        billingCycle: subscription.billing_cycle || 'annual',
        currentPeriodEnd: subscription.current_period_end,
        studentQuota: subscription.student_quota || 250,
        activeStudentsCount: subscription.active_students_count || 0,
        currency: subscription.currency || 'USD',
      },
    });
  } catch (err) {
    reportInternalError(res, err, 'Billing:GetSubscription');
  }
});

// POST /billing/checkout
router.post('/checkout', authenticate, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { collegeCode, planId, studentCount, currency, billingCycle, successUrl, cancelUrl } = req.body;
    const targetCode = await resolveScopedCollegeCode(req, collegeCode);
    if (!targetCode) {
      return res.status(400).json({ success: false, detail: 'College code is required' });
    }

    const session = await BillingService.createCheckoutSession(targetCode, {
      planId,
      studentCount,
      currency,
      billingCycle,
      successUrl,
      cancelUrl,
    });

    res.json({ success: true, checkoutSession: session });
  } catch (err) {
    if (err.isOperational) {
      return res.status(err.status).json({ success: false, detail: err.message, code: err.code });
    }
    reportInternalError(res, err, 'Billing:CreateCheckout');
  }
});

// GET /billing/invoices
router.get('/invoices', authenticate, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const targetCode = await resolveScopedCollegeCode(req, req.query.collegeCode);
    if (!targetCode) {
      return res.status(400).json({ success: false, detail: 'College code is required' });
    }

    const invoices = await BillingService.getInvoices(targetCode);
    res.json({ success: true, count: invoices.length, invoices });
  } catch (err) {
    if (err.isOperational) {
      return res.status(err.status).json({ success: false, detail: err.message });
    }
    reportInternalError(res, err, 'Billing:GetInvoices');
  }
});

// POST /billing/webhook
router.post('/webhook', (req, res) => {
  try {
    const sig = req.headers['stripe-signature'];
    const rawPayload = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : (Buffer.isBuffer(req.body) || typeof req.body === 'string' ? req.body : null);
    const valid = BillingService.verifyWebhookSignature(rawPayload, sig);
    if (!valid) {
      return res.status(401).json({ success: false, detail: 'Invalid webhook signature.' });
    }
    const parsedPayload = JSON.parse(Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : rawPayload);
    const event = parsedPayload?.type || 'unknown';
    console.log(`[Billing Webhook] Verified event: ${event}`);
    res.json({ received: true });
  } catch (err) {
    if (err.isOperational) {
      return res.status(err.status).json({ success: false, detail: err.message });
    }
    reportInternalError(res, err, 'Billing:Webhook');
  }
});

module.exports = router;
