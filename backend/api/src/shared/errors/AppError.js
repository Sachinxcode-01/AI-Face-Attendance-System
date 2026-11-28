'use strict';

class AppError extends Error {
  constructor(message, { status = 500, code = 'INTERNAL_ERROR', details = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class AuthenticationError extends AppError {
  constructor(message = 'Authentication required.', details = null) {
    super(message, { status: 401, code: 'AUTHENTICATION_ERROR', details });
  }
}

class AuthorisationError extends AppError {
  constructor(message = 'Insufficient permissions.', details = null) {
    super(message, { status: 403, code: 'AUTHORISATION_ERROR', details });
  }
}

class ValidationError extends AppError {
  constructor(message = 'The submitted information is invalid.', details = null) {
    super(message, { status: 400, code: 'VALIDATION_ERROR', details });
  }
}

class ResourceNotFoundError extends AppError {
  constructor(message = 'Requested resource was not found.', details = null) {
    super(message, { status: 404, code: 'RESOURCE_NOT_FOUND', details });
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource conflict detected.', details = null) {
    super(message, { status: 409, code: 'CONFLICT_ERROR', details });
  }
}

class RateLimitError extends AppError {
  constructor(message = 'Too many requests. Please try again later.', retryAfter = 60) {
    super(message, { status: 429, code: 'RATE_LIMIT_EXCEEDED', details: { retryAfter } });
    this.retryAfter = retryAfter;
  }
}

class BusinessRuleError extends AppError {
  constructor(message = 'Operation violates a business rule.', details = null) {
    super(message, { status: 422, code: 'BUSINESS_RULE_ERROR', details });
  }
}

class DatabaseError extends AppError {
  constructor(message = 'Database operation failed.', details = null) {
    super(message, { status: 500, code: 'DATABASE_ERROR', details });
  }
}

class ExternalServiceError extends AppError {
  constructor(message = 'External service request failed.', details = null) {
    super(message, { status: 502, code: 'EXTERNAL_SERVICE_ERROR', details });
  }
}

class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable.', details = null) {
    super(message, { status: 503, code: 'SERVICE_UNAVAILABLE', details });
  }
}

module.exports = {
  AppError,
  AuthenticationError,
  AuthorisationError,
  ValidationError,
  ResourceNotFoundError,
  ConflictError,
  RateLimitError,
  BusinessRuleError,
  DatabaseError,
  ExternalServiceError,
  ServiceUnavailableError,
};
