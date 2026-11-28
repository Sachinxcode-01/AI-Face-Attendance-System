'use strict';

const metrics = require('../../monitoring/metrics');
const tracer = require('../../monitoring/tracer');

module.exports = { ...metrics, tracer };
