'use strict';

const crypto = require('crypto');
const verificationService = require('./verification.service');

function getRequestId(req) {
  return req.id || req.headers['x-request-id'] || crypto.randomUUID();
}

async function sendLoginOtp(req, res) {
  try {
    const result = await verificationService.requestLoginOtp({
      email: req.body.email,
      requestId: getRequestId(req),
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('[Auth] OTP send error:', error);
    return res.status(500).json({ detail: 'Unable to send verification code.' });
  }
}

function createVerifyLoginOtpHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const result = await verificationService.verifyLoginOtp({
        email: req.body.email,
        otp: req.body.otp,
        req,
        res,
        requestId: getRequestId(req),
        logSecurityEvent,
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[Auth] OTP verify error:', error);
      return res.status(500).json({ detail: 'Unable to verify code.' });
    }
  };
}

async function sendEmailVerification(req, res) {
  try {
    const result = await verificationService.requestEmailVerification({
      email: req.body.email,
      requestId: getRequestId(req),
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('[Auth] Email verification send error:', error);
    return res.status(500).json({ detail: 'Unable to send verification code.' });
  }
}

function createVerifyEmailHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const result = await verificationService.verifyEmailOwnership({
        email: req.body.email,
        otp: req.body.otp,
        req,
        requestId: getRequestId(req),
        logSecurityEvent,
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[Auth] Email verify error:', error);
      return res.status(500).json({ detail: 'Unable to verify email.' });
    }
  };
}

module.exports = {
  sendLoginOtp,
  createVerifyLoginOtpHandler,
  sendEmailVerification,
  createVerifyEmailHandler,
};
