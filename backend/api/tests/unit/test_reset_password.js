const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });
process.env.NODE_ENV = 'test';

const MONGODB_URL = process.env.MONGODB_URL || 'mongodb://localhost:27017/smartface';
const TEST_EMAIL = 'test_reset_pwd_user@smartface.pro';
const INITIAL_PASSWORD = 'InitialSecure123!@#';
const NEW_PASSWORD = 'NewSecure123!_@#';

async function runTest() {
  console.log('🔋 Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URL, { dbName: 'smartface' });
  console.log('✅ MongoDB connected.');

  const User = require('../../src/models/User');
  const Otp = require('../../src/models/Otp');
  const AuthService = require('../../src/services/authService');
  const EmailService = require('../../src/services/emailService');
  const { awaitPendingJobs } = require('../../src/utils/jobTracker');

  const app = express();
  app.use(express.json());
  app.use('/auth', require('../../src/routes/auth'));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${server.address().port}`;

  const origSendOtp = EmailService.sendOtp;
  let capturedOtp = null;
  EmailService.sendOtp = async (to, otp) => {
    if (String(to).toLowerCase() === TEST_EMAIL) {
      capturedOtp = String(otp);
    }
    return true;
  };

  try {
    await User.deleteOne({ email: TEST_EMAIL });
    await Otp.deleteMany({ email: TEST_EMAIL });

    const hashedPassword = await AuthService.hashPassword(INITIAL_PASSWORD);
    await User.create({
      email: TEST_EMAIL,
      full_name: 'Reset Test User',
      role: 'student',
      account_status: 'active',
      email_verified: true,
      password: hashedPassword,
    });

    console.log('\n📡 Sending password reset OTP request to backend /auth/forgot-password...');
    const sendRes = await fetch(`${apiUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL }),
    });
    const sendData = await sendRes.json();
    console.log('Response:', sendData);

    if (sendRes.status !== 200) {
      throw new Error(`Failed to request password reset OTP: ${sendData.detail}`);
    }

    await awaitPendingJobs();
    if (!capturedOtp || !/^\d{6}$/.test(capturedOtp)) {
      throw new Error(`Expected 6-digit reset OTP to be dispatched, got: ${capturedOtp}`);
    }

    console.log('\n🔎 Verifying password_reset OTP is stored hashed in MongoDB...');
    const otpRecord = await Otp.findOne({ email: TEST_EMAIL, type: 'password_reset' });
    if (!otpRecord) {
      throw new Error('No password reset OTP record found in database!');
    }
    if (otpRecord.otp === capturedOtp || !/^[a-f0-9]{64}$/i.test(otpRecord.otp)) {
      throw new Error('Password reset OTP must be stored as a 64-char HMAC-SHA256 digest.');
    }
    console.log(`✅ Verified hashed OTP in database (Type: ${otpRecord.type})`);

    console.log('\n📡 Testing rejection of invalid OTP...');
    const invalidVerifyRes = await fetch(`${apiUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, otp: '000000', new_password: NEW_PASSWORD }),
    });
    if (invalidVerifyRes.status === 200) {
      throw new Error('Vulnerability: The server accepted an invalid OTP code!');
    }
    console.log('✅ Invalid OTP successfully rejected.');

    console.log('\n📡 Testing password reset with correct OTP...');
    const verifyRes = await fetch(`${apiUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, otp: capturedOtp, new_password: NEW_PASSWORD }),
    });
    const verifyData = await verifyRes.json();
    console.log('Response:', verifyData);

    if (verifyRes.status !== 200) {
      throw new Error(`Password reset failed: ${verifyData.detail}`);
    }
    console.log('🎉 SUCCESS: Password Reset passed!');

    console.log('\n📡 Verifying login works with new password...');
    const loginRes = await fetch(`${apiUrl}/auth/login-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, password: NEW_PASSWORD }),
    });
    const loginData = await loginRes.json();
    if (loginRes.status !== 200 || !loginData.access_token) {
      throw new Error(`Login with reset password failed: ${JSON.stringify(loginData)}`);
    }
    console.log('✅ Login with new password succeeded.');
  } finally {
    EmailService.sendOtp = origSendOtp;
    await awaitPendingJobs();
    await User.deleteOne({ email: TEST_EMAIL }).catch(() => {});
    await Otp.deleteMany({ email: TEST_EMAIL }).catch(() => {});
    server.close();
    await mongoose.connection.close();
    console.log('🏁 Test completed successfully.');
  }
}

runTest().catch((err) => {
  console.error('\n❌ TEST FAILED:', err.message);
  process.exitCode = 1;
});
