'use strict';

const { EventEmitter } = require('events');
const { eventBus, DOMAIN_EVENTS } = require('../../events/eventBus');

const liveStreamHub = new EventEmitter();
liveStreamHub.setMaxListeners(200);

function emitStreamEvent(collegeId, payload) {
  liveStreamHub.emit('attendance:event', {
    collegeId: collegeId || null,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

function publishAttendanceRecorded(payload) {
  emitStreamEvent(payload?.collegeId, { event: DOMAIN_EVENTS.ATTENDANCE_RECORDED, ...payload });
  return eventBus.publish(DOMAIN_EVENTS.ATTENDANCE_RECORDED, payload);
}

function publishAttendanceCorrected(payload) {
  emitStreamEvent(payload?.collegeId, { event: DOMAIN_EVENTS.ATTENDANCE_CORRECTED, ...payload });
  return eventBus.publish(DOMAIN_EVENTS.ATTENDANCE_CORRECTED, payload);
}

function publishDisputeStatusChanged(payload) {
  emitStreamEvent(payload?.collegeId, { event: DOMAIN_EVENTS.DISPUTE_STATUS_CHANGED, ...payload });
  return eventBus.publish(DOMAIN_EVENTS.DISPUTE_STATUS_CHANGED, payload);
}

function subscribeLiveStream(handler) {
  liveStreamHub.on('attendance:event', handler);
  return () => liveStreamHub.off('attendance:event', handler);
}

module.exports = {
  liveStreamHub,
  emitStreamEvent,
  subscribeLiveStream,
  publishAttendanceRecorded,
  publishAttendanceCorrected,
  publishDisputeStatusChanged,
};

