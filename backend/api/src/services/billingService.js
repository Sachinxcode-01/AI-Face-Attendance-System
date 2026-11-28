'use strict';

const crypto = require('crypto');
const College = require('../models/College');
const { ServiceUnavailableError, ResourceNotFoundError, ValidationError } = require('../shared/errors/AppError');

class BillingService {
  static getPlans() {
    return [
      {
        id: 'pilot',
        name: 'Campus Pilot',
        pricePerStudentYearUSD: 0,
        fixedPriceUSD: 499,
        trialDays: 60,
        studentQuota: 250,
        features: [
          'Up to 250 enrolled students',
          'Kiosk Biometric Face Scan Mode',
          'Dynamic Anti-Proxy QR Check-In',
          'Faculty & Student Mobile Apps',
          'Standard Email Notifications',
          'Daily Attendance CSV Export',
          'Community Support & SLA',
        ],
      },
      {
        id: 'standard',
        name: 'Standard College',
        pricePerStudentYearUSD: 1.20,
        minStudents: 500,
        trialDays: 0,
        features: [
          '500 to 5,000 enrolled students',
          'Full Multi-Department Hierarchy',
          'OneRoster 1.2 CSV Ingestion',
          'Super Admin & Admin Sentinel',
          'Automated Parent SMS/Email Alerts',
          '99.9% Uptime SLA Guarantee',
          'Business Hours Technical Support',
        ],
      },
      {
        id: 'enterprise',
        name: 'Enterprise Multi-Campus',
        pricePerStudentYearUSD: 0.85,
        minStudents: 2500,
        trialDays: 0,
        features: [
          'Unlimited campus enrollment',
          'White-Label Custom Domain & Theme',
          'Direct Canvas / Moodle / Blackboard API Sync',
          'SMS OTP Failover Engine Enabled',
          'Dedicated Multi-Region Cloud Cluster',
          '24/7/365 SRE On-Call & 99.99% SLA',
          'Government Tender & GeM Compliance Pack',
        ],
      },
    ];
  }

  static calculateQuote({ planId, studentCount, currency = 'USD', billingCycle = 'annual' }) {
    const plans = this.getPlans();
    const plan = plans.find((p) => p.id === planId) || plans[1];
    const exchangeRate = String(currency || 'USD').toUpperCase() === 'INR' ? 85.0 : 1.0;
    const count = Math.max(Number(studentCount) || plan.minStudents || 500, plan.minStudents || 0);

    const annualCostUSD = plan.id === 'pilot' ? plan.fixedPriceUSD : count * plan.pricePerStudentYearUSD;
    const annualCost = Math.round(annualCostUSD * exchangeRate);
    const monthlyCost = Math.round((annualCost / 12) * 1.15);

    return {
      planId: plan.id,
      planName: plan.name,
      studentCount: count,
      currency: String(currency || 'USD').toUpperCase(),
      billingCycle,
      annualTotal: annualCost,
      monthlyTotal: monthlyCost,
      amountToCharge: billingCycle === 'annual' ? annualCost : monthlyCost,
      effectivePricePerStudentYear: (annualCost / count).toFixed(2),
    };
  }

  static async createCheckoutSession(collegeCode, { planId, studentCount, currency, billingCycle, successUrl, cancelUrl }) {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new ServiceUnavailableError('External payment gateway (Stripe) is not configured.');
    }
    const normalizedCurrency = String(currency || 'USD').toUpperCase();
    if (!['USD', 'INR'].includes(normalizedCurrency)) {
      throw new ValidationError('Unsupported currency. Only USD and INR are supported.');
    }
    const college = await College.findOne({ code: String(collegeCode).toUpperCase() });
    if (!college) {
      throw new ResourceNotFoundError(`College ${collegeCode} not found.`);
    }

    const quote = this.calculateQuote({ planId, studentCount, currency: normalizedCurrency, billingCycle });
    const params = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price_data][currency]': quote.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(Math.round(quote.amountToCharge * 100)),
      'line_items[0][price_data][product_data][name]': `SmartFace ${quote.planName}`,
      'line_items[0][price_data][recurring][interval]': quote.billingCycle === 'monthly' ? 'month' : 'year',
      'line_items[0][quantity]': '1',
      client_reference_id: college.code,
      success_url: successUrl || 'https://ai-face-attendance-system-portal.vercel.app/admin/super-admin?billing=success',
      cancel_url: cancelUrl || 'https://ai-face-attendance-system-portal.vercel.app/admin/super-admin?billing=cancelled',
    });

    const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new ValidationError(data?.error?.message || 'Unable to create Stripe checkout session.');
    }

    return {
      sessionId: data.id,
      url: data.url,
      quote,
      expiresAt: data.expires_at ? new Date(data.expires_at * 1000).toISOString() : null,
    };
  }

  static async getInvoices(collegeCode) {
    const college = await College.findOne({ code: String(collegeCode).toUpperCase() }).lean();
    if (!college) {
      throw new ResourceNotFoundError(`College ${collegeCode} not found.`);
    }
    // Return persisted invoices if recorded; never fabricate paid invoices.
    return Array.isArray(college.subscription?.invoices) ? college.subscription.invoices : [];
  }

  static verifyWebhookSignature(rawBody, signatureHeader) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      throw new ServiceUnavailableError('Billing webhook secret is not configured.');
    }
    if (!signatureHeader || typeof signatureHeader !== 'string') {
      return false;
    }
    if (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') {
      return false;
    }
    let timestamp = null;
    const v1Signatures = [];
    for (const segment of signatureHeader.split(',')) {
      const eqIdx = segment.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = segment.slice(0, eqIdx).trim();
      const val = segment.slice(eqIdx + 1).trim();
      if (key === 't' && !timestamp) timestamp = val;
      if (key === 'v1' && val) v1Signatures.push(val);
    }
    if (!timestamp || v1Signatures.length === 0) return false;
    const timestampSeconds = Number(timestamp);
    if (!Number.isFinite(timestampSeconds) || Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > 300) {
      return false;
    }
    const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'hex');
    return v1Signatures.some((sig) => {
      const b = Buffer.from(sig, 'hex');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
  }
}

module.exports = BillingService;
