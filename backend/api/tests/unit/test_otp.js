const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });
process.env.NODE_ENV = 'test';

const MONGODB_URL = process.env.MONGODB_URL || 'mongodb://localhost:27017/smartface';
const TEST_EMAIL = 'test_otp_user@rec.edu';

async function runTest() {
  console.log('🔋 Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URL, { dbName: 'smartface' });
  console.log('✅ MongoDB connected.');

  const User = require('../../src/models/User');
  const Otp = require('../../src/models/Otp');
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
    console.log(`\n👤 Setting up test user: ${TEST_EMAIL}`);
    await User.deleteOne({ email: TEST_EMAIL });
    await Otp.deleteMany({ email: TEST_EMAIL });

    await User.create({
      email: TEST_EMAIL,
      full_name: 'Test OTP User',
      role: 'student',
      account_status: 'active',
      email_verified: true,
      biometric_registered: false,
    });
    console.log('✅ Test user created.');

    console.log('\n📡 Sending OTP request to backend /auth/login-otp/send...');
    const sendRes = await fetch(`${apiUrl}/auth/login-otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL }),
    });
    const sendData = await sendRes.json();
    console.log('Response:', sendData);

    if (sendRes.status !== 200) {
      throw new Error(`Failed to request OTP: ${sendData.detail}`);
    }

    await awaitPendingJobs();
    if (!capturedOtp || !/^\d{6}$/.test(capturedOtp)) {
      throw new Error(`Expected 6-digit OTP to be dispatched, got: ${capturedOtp}`);
    }

    console.log('\n🔎 Verifying OTP is stored hashed in MongoDB...');
    const otpRecord = await Otp.findOne({ email: TEST_EMAIL, type: 'login' });
    if (!otpRecord) {
      throw new Error('No OTP record found in database!');
    }
    if (otpRecord.otp === capturedOtp || !/^[a-f0-9]{64}$/i.test(otpRecord.otp)) {
      throw new Error('OTP must be stored as a 64-char HMAC-SHA256 digest, not plaintext.');
    }
    console.log(`✅ Verified hashed OTP in database (Expires: ${otpRecord.expiry})`);

    console.log('\n📡 Sending invalid OTP to verify rejection...');
    const badRes = await fetch(`${apiUrl}/auth/login-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, otp: '000000' }),
    });
    if (badRes.status === 200) {
      throw new Error('Invalid OTP was accepted!');
    }
    console.log('✅ Invalid OTP rejected.');

    console.log('\n📡 Sending OTP verification to backend /auth/login-otp/verify...');
    const verifyRes = await fetch(`${apiUrl}/auth/login-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, otp: capturedOtp }),
    });
    const verifyData = await verifyRes.json();
    console.log('Response:', verifyData);

    if (verifyRes.status === 200 && verifyData.access_token) {
      console.log('\n🎉 SUCCESS: OTP Verification passed and JWT access token issued!');
    } else {
      throw new Error(`OTP Verification failed: ${verifyData.detail}`);
    }
  } finally {
    EmailService.sendOtp = origSendOtp;
    await awaitPendingJobs();
    console.log('\n🧹 Cleaning up database...');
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
