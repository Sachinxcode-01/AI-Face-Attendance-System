'use strict';

const FORBIDDEN_NOSQL_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function sanitizeNoSQL(obj) {
  if (obj && typeof obj === 'object') {
    for (const key of Object.keys(obj)) {
      if (key.startsWith('$') || key.includes('.') || FORBIDDEN_NOSQL_KEYS.has(key)) {
        delete obj[key];
      } else {
        sanitizeNoSQL(obj[key]);
      }
    }
  }
}

function inputSanitizer(req, res, next) {
  if (req.body) sanitizeNoSQL(req.body);
  if (req.query) sanitizeNoSQL(req.query);
  if (req.params) sanitizeNoSQL(req.params);
  next();
}

module.exports = { sanitizeNoSQL, inputSanitizer };
