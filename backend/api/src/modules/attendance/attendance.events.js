'use strict';

const { eventBus, DOMAIN_EVENTS } = require('../../events/eventBus');

function publishAttendanceRecorded(payload) {
  return eventBus.publish(DOMAIN_EVENTS.ATTENDANCE_RECORDED, payload);
}

function publishAttendanceCorrected(payload) {
  return eventBus.publish(DOMAIN_EVENTS.ATTENDANCE_CORRECTED, payload);
}

function publishDisputeStatusChanged(payload) {
  return eventBus.publish(DOMAIN_EVENTS.DISPUTE_STATUS_CHANGED, payload);
}

module.exports = {
  publishAttendanceRecorded,
  publishAttendanceCorrected,
  publishDisputeStatusChanged,
};

