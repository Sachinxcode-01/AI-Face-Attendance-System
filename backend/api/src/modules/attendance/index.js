'use strict';

module.exports = {
  ...require('../../services/studentAttendanceService'),
  calculator: require('../../services/attendanceCalculator'),
  repository: require('../../repositories/attendanceRepository'),
};
