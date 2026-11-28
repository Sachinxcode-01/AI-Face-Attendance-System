'use strict';

const crypto = require('crypto');

const SAFE_REQ_ID_RE = /^[a-zA-Z0-9._-]{8,64}$/;

function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && SAFE_REQ_ID_RE.test(incoming)
    ? incoming
    : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  next();
}

module.exports = requestIdMiddleware;
