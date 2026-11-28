'use strict';

const service = require('./attendance.service');
const repository = require('./attendance.repository');
const calculator = require('./attendance.calculator');
const policy = require('./attendance.policy');
const schemas = require('./attendance.schema');
const events = require('./attendance.events');

module.exports = {
  ...service,
  service,
  repository,
  calculator,
  policy,
  schemas,
  events,
};
