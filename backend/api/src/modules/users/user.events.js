'use strict';

const { DOMAIN_EVENTS } = require('../../events/eventBus');
const { emitAdminDomainEvent } = require('../admin/interconnection.service');

function publishUserEvent(eventName, { collegeId, actorEmail, userId, targetEmails = [], summary = {} }) {
  return emitAdminDomainEvent(eventName, {
    collegeId,
    actorEmail,
    resourceType: 'user',
    resourceId: userId ? String(userId) : null,
    summary,
    targetEmails,
  });
}

module.exports = {
  DOMAIN_EVENTS,
  publishUserEvent,
};
