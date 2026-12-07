'use strict';

const sessions = require('./adminCommandCentre.sessions');
const records = require('./adminCommandCentre.records');
const governance = require('./adminCommandCentre.governance');

module.exports = {
  ...sessions,
  ...records,
  ...governance,
};
