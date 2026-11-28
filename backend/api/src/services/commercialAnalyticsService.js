'use strict';

const College = require('../models/College');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Device = require('../models/Device');

class CommercialAnalyticsService {
  /**
   * Returns consolidated SaaS metrics derived from authoritative MongoDB collections.
   * External CRM/payment metrics are reported as unconfigured rather than fabricated.
   */
  static async getExecutiveMetrics() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [colleges, totalCollegesCount, totalEnrolledStudents, kiosksDeployed, monthlyAttendanceTransactions] = await Promise.all([
      College.find({ is_active: true }).select('subscription').lean(),
      College.countDocuments(),
      User.countDocuments({ role: 'student' }),
      Device.countDocuments({ status: { $ne: 'decommissioned' } }),
      Attendance.countDocuments({ timestamp: { $gte: thirtyDaysAgo } }),
    ]);

    const activeInstitutionsCount = colleges.length;
    const tierCounts = { pilot: 0, standard: 0, enterprise: 0 };
    for (const c of colleges) {
      const plan = c.subscription?.plan || 'pilot';
      if (tierCounts[plan] !== undefined) tierCounts[plan] += 1;
    }

    const pct = (count) => (activeInstitutionsCount > 0 ? `${((count / activeInstitutionsCount) * 100).toFixed(1)}%` : '0.0%');

    return {
      billingConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      financials: {
        mrrUSD: null,
        arrUSD: null,
        arpuUSD: null,
        note: process.env.STRIPE_SECRET_KEY
          ? 'Billing provider configured'
          : 'External billing provider (Stripe) not configured; revenue figures unavailable.',
      },
      scale: {
        totalInstitutions: activeInstitutionsCount,
        totalEnrolledStudents,
        averageStudentsPerCampus: totalCollegesCount > 0 ? Math.round(totalEnrolledStudents / totalCollegesCount) : 0,
        kiosksDeployed,
        monthlyAttendanceTransactions,
      },
      tierDistribution: {
        pilot: { count: tierCounts.pilot, percentage: pct(tierCounts.pilot) },
        standard: { count: tierCounts.standard, percentage: pct(tierCounts.standard) },
        enterprise: { count: tierCounts.enterprise, percentage: pct(tierCounts.enterprise) },
      },
    };
  }

  /**
   * Returns CRM sales pipeline status. No external CRM is integrated in this repository.
   */
  static getSalesPipeline() {
    return {
      crmConfigured: false,
      stages: [],
      totalPipelineValueUSD: 0,
      weightedPipelineValueUSD: 0,
      note: 'No external CRM integration configured.',
    };
  }

  /**
   * Returns revenue forecast status based on configured billing state.
   */
  static async getRevenueForecast() {
    const activeInstitutions = await College.countDocuments({ is_active: true });
    return {
      billingConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      currentActiveInstitutions: activeInstitutions,
      quarters: [],
      note: 'Forward revenue projection requires configured billing history.',
    };
  }
}

module.exports = CommercialAnalyticsService;
