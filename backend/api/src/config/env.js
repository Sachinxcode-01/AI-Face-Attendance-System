'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../../.env') });

function validateEnv({ exitOnError = true } = {}) {
  const requiredEnvVars = ['FACE_SCANNER_TOKEN'];
  const missingEnvVars = [];

  for (const varName of requiredEnvVars) {
    const val = process.env[varName];
    if (!val || val.trim() === '') {
      missingEnvVars.push(varName);
    }
  }

  const emailProvider = (process.env.EMAIL_PROVIDER || 'resend').toLowerCase().trim();
  if (emailProvider === 'resend') {
    if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY.trim() === '') {
      missingEnvVars.push('RESEND_API_KEY');
    }
  } else if (emailProvider === 'gmail_api' || emailProvider === 'gmail') {
    if (!(process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID)?.trim()) {
      missingEnvVars.push('GMAIL_CLIENT_ID / GOOGLE_CLIENT_ID');
    }
    if (!(process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET)?.trim()) {
      missingEnvVars.push('GMAIL_CLIENT_SECRET / GOOGLE_CLIENT_SECRET');
    }
    if (!process.env.GMAIL_REFRESH_TOKEN?.trim()) {
      missingEnvVars.push('GMAIL_REFRESH_TOKEN');
    }
    if (!(process.env.GMAIL_SENDER_EMAIL || process.env.EMAIL_FROM || process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_USER)?.trim()) {
      missingEnvVars.push('GMAIL_SENDER_EMAIL / EMAIL_FROM');
    }
  } else if (emailProvider === 'smtp') {
    if (!(process.env.SMTP_USER || process.env.EMAIL_USER)?.trim()) {
      missingEnvVars.push('EMAIL_USER / SMTP_USER');
    }
    if (!(process.env.SMTP_PASS || process.env.EMAIL_PASSWORD)?.trim()) {
      missingEnvVars.push('EMAIL_PASSWORD / SMTP_PASS');
    }
  } else if (!process.env.BREVO_API_KEY || process.env.BREVO_API_KEY.trim() === '') {
    missingEnvVars.push('BREVO_API_KEY');
  }

  if (!['smtp', 'gmail_api', 'gmail'].includes(emailProvider) && !process.env.EMAIL_FROM && !process.env.EMAIL_FROM_ADDRESS) {
    missingEnvVars.push('EMAIL_FROM');
  }

  const mongoUrl = process.env.MONGODB_URL || process.env.MONGO_URI;
  if (!mongoUrl || mongoUrl.trim() === '') {
    missingEnvVars.push('MONGODB_URL / MONGO_URI');
  }

  const jwtSecret = process.env.SECRET_KEY || process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.trim() === '') {
    missingEnvVars.push('SECRET_KEY / JWT_SECRET');
  }

  if (missingEnvVars.length > 0 && exitOnError) {
    console.error('\n======================================================================');
    console.error('❌ CRITICAL STARTUP CONFIGURATION ERROR: Missing Required Environments');
    console.error('======================================================================');
    missingEnvVars.forEach((v) => {
      console.error(`🚨 ${v} is missing or empty in the environment configuration.`);
    });
    console.error('======================================================================\n');
    process.exit(1);
  }

  return { valid: missingEnvVars.length === 0, missingEnvVars };
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  appEnv: process.env.APP_ENV || process.env.NODE_ENV || 'development',
  isProduction: process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 8000),
  mongoUrl: process.env.MONGODB_URL || process.env.MONGO_URI || 'mongodb://localhost:27017/smartface',
  dbName: process.env.DATABASE_NAME || 'smartface',
  jwtSecret: process.env.SECRET_KEY || process.env.JWT_SECRET || '',
  aiServiceUrl: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001',
  emailProvider: process.env.EMAIL_PROVIDER || 'resend',
  corsOrigins: process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || '',
};

module.exports = { env, validateEnv };
