'use strict';

function notFoundHandler(req, res) {
  const requestId = req.requestId || req.headers['x-request-id'] || null;
  res.status(404).json({
    success: false,
    detail: `Cannot ${req.method} ${req.path}`,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Cannot ${req.method} ${req.path}`,
    },
    meta: { requestId },
  });
}

function globalErrorHandler(err, req, res, _next) {
  const requestId = req.requestId || req.headers['x-request-id'] || null;
  console.error(`[Error][${requestId || 'no-req-id'}]`, err);

  if (err.name === 'CastError' || err.name === 'ValidationError' || (err.message && err.message.includes('Cast to string failed'))) {
    return res.status(400).json({
      success: false,
      detail: 'Invalid request data',
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
      },
      meta: { requestId },
    });
  }

  if (err.code === 11000) {
    return res.status(409).json({
      success: false,
      detail: 'Duplicate resource conflict.',
      error: {
        code: 'CONFLICT_ERROR',
        message: 'Duplicate resource conflict.',
      },
      meta: { requestId },
    });
  }

  if (err.isOperational) {
    if (err.retryAfter) {
      res.set('Retry-After', String(err.retryAfter));
    }
    return res.status(err.status).json({
      success: false,
      detail: err.message,
      error: {
        code: err.code,
        message: err.message,
      },
      meta: { requestId },
    });
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  const safeMessage = status < 500 ? (err.message || 'Request could not be processed.') : 'Internal server error.';
  return res.status(status).json({
    success: false,
    detail: safeMessage,
    error: {
      code: status < 500 ? 'REQUEST_ERROR' : 'INTERNAL_ERROR',
      message: safeMessage,
    },
    meta: { requestId },
  });
}

module.exports = { notFoundHandler, globalErrorHandler };
