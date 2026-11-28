'use strict';

const studentAttendanceService = require('../../services/studentAttendanceService');
const calculator = require('./attendance.calculator');
const repository = require('./attendance.repository');
const policy = require('./attendance.policy');
const events = require('./attendance.events');

async function simulateForecastForStudent(studentEmail, { target, attendUpcoming = 0, missUpcoming = 0, subject = null } = {}) {
  const summary = await studentAttendanceService.getStudentAttendanceSummary(studentEmail);
  if (!summary) return null;

  const resolvedTarget = target != null ? Number(target) : summary.policy.minPercentage;
  let baseAttended = summary.total_present;
  let baseConducted = summary.total_conducted;

  if (subject && subject !== 'all') {
    const sub = summary.subjects.find((s) => s.subject.toLowerCase() === subject.toLowerCase());
    baseAttended = sub ? sub.attended : 0;
    baseConducted = sub ? sub.conducted : 0;
  }

  const simulation = calculator.simulateScenario({
    attended: baseAttended,
    conducted: baseConducted,
    attendUpcoming: Math.max(0, Math.min(500, parseInt(attendUpcoming, 10) || 0)),
    missUpcoming: Math.max(0, Math.min(500, parseInt(missUpcoming, 10) || 0)),
    target: resolvedTarget,
  });

  return {
    scope: subject || 'overall',
    current: { attended: baseAttended, conducted: baseConducted },
    simulation,
  };
}

module.exports = {
  ...studentAttendanceService,
  simulateForecastForStudent,
  repository,
  policy,
  events,
};

