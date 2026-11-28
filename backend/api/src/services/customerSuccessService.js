'use strict';

const College = require('../models/College');
const Session = require('../models/Session');
const Attendance = require('../models/Attendance');
const { ResourceNotFoundError } = require('../shared/errors/AppError');

class CustomerSuccessService {
  /**
   * Computes portfolio-wide customer success metrics strictly from real database records.
   */
  static async getPortfolioOverview() {
    const colleges = await College.find({ is_active: true }).lean();

    if (colleges.length === 0) {
      return {
        totalInstitutions: 0,
        averageHealthScore: null,
        portfolioStatus: 'NO_DATA',
        distribution: { HEALTHY: 0, NEUTRAL: 0, AT_RISK: 0, CRITICAL: 0 },
        atRiskCount: 0,
        atRiskInstitutions: [],
      };
    }

    let totalScore = 0;
    let scoredCount = 0;
    const distribution = { HEALTHY: 0, NEUTRAL: 0, AT_RISK: 0, CRITICAL: 0 };
    const atRiskInstitutions = [];

    for (const inst of colleges) {
      const telemetry = inst.health_telemetry || {};
      const score = typeof telemetry.score === 'number' ? telemetry.score : null;
      if (score !== null) {
        totalScore += score;
        scoredCount += 1;
      }

      const category = telemetry.category || (
        score === null ? 'NEUTRAL'
          : score >= 85 ? 'HEALTHY'
            : score >= 70 ? 'NEUTRAL'
              : score >= 50 ? 'AT_RISK' : 'CRITICAL'
      );
      distribution[category] = (distribution[category] || 0) + 1;

      if (category === 'AT_RISK' || category === 'CRITICAL') {
        atRiskInstitutions.push({
          name: inst.name,
          code: inst.code,
          score,
          category,
          openTickets: telemetry.open_tickets_count || 0,
          recommendation: score !== null && score < 50
            ? 'Immediate On-Site Visit Required'
            : 'Schedule CSM Bi-Weekly Health Review',
        });
      }
    }

    const averageHealthScore = scoredCount > 0 ? Math.round(totalScore / scoredCount) : null;

    return {
      totalInstitutions: colleges.length,
      averageHealthScore,
      portfolioStatus: averageHealthScore === null ? 'NO_DATA' : (averageHealthScore >= 80 ? 'EXCELLENT' : 'NEEDS_ATTENTION'),
      distribution,
      atRiskCount: atRiskInstitutions.length,
      atRiskInstitutions,
    };
  }

  /**
   * Generates a real institutional health scorecard from database activity.
   */
  static async getInstitutionScorecard(collegeCode) {
    const college = await College.findOne({ code: String(collegeCode || '').toUpperCase() }).lean();
    if (!college) {
      throw new ResourceNotFoundError(`College ${collegeCode} not found.`);
    }

    const collegeId = college._id.toString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [sessionsCount, attendanceAgg] = await Promise.all([
      Session.countDocuments({ college_id: collegeId, start_time: { $gte: thirtyDaysAgo } }),
      Attendance.aggregate([
        { $match: { college_id: collegeId, timestamp: { $gte: thirtyDaysAgo } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const attendanceCount = attendanceAgg[0]?.total || 0;
    const presentCount = attendanceAgg[0]?.present || 0;

    const telemetry = college.health_telemetry || {};
    const attendanceRate = attendanceCount > 0 ? Math.round((presentCount / attendanceCount) * 100) : null;

    return {
      collegeName: college.name,
      collegeCode: college.code,
      overallScore: typeof telemetry.score === 'number' ? telemetry.score : null,
      category: telemetry.category || 'NEUTRAL',
      activityLast30Days: {
        sessionsConducted: sessionsCount,
        attendanceRecords: attendanceCount,
        attendanceRatePercent: attendanceRate,
      },
      openTicketsCount: telemetry.open_tickets_count || 0,
    };
  }
}

module.exports = CustomerSuccessService;
