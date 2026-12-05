'use strict';

const assert = require('assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_demo_pilot_secret_32_chars_long';
process.env.MONGODB_URL = process.env.MONGODB_URL || 'mongodb://localhost:27017/smartface';

const app = require('../../src/app');
const EmailService = require('../../src/services/emailService');
const { awaitPendingJobs } = require('../../src/utils/jobTracker');

async function run() {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const origSendEmail = EmailService.sendEmail;
  const sentEmails = [];
  EmailService.sendEmail = async (opts) => {
    sentEmails.push(opts);
    return true;
  };

  try {
    const badPilot = await fetch(`${baseUrl}/api/pilot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bad-email' }),
    });
    assert.strictEqual(badPilot.status, 400, 'Invalid pilot payload should return 400');

    const okPilot = await fetch(`${baseUrl}/api/pilot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Dr. Priya Nair',
        email: 'priya@campus.edu',
        institution: 'National Tech Institute',
        campusSize: '4000',
        phone: '+919876543210',
        program: { duration: '30_day', timeline: 'immediate' },
        applicant: { role: 'Dean' },
      }),
    });
    assert.strictEqual(okPilot.status, 200, 'Valid /api/pilot request should return 200');
    const pilotJson = await okPilot.json();
    assert.strictEqual(pilotJson.success, true);
    assert.ok(/pilot/i.test(pilotJson.message), 'Pilot response should reference pilot application');

    const okDemo = await fetch(`${baseUrl}/api/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Sam Lee',
        email: 'sam@campus.edu',
        institution: 'State College',
        campusSize: '1500',
      }),
    });
    assert.strictEqual(okDemo.status, 200, 'Valid /api/demo request should return 200');

    await awaitPendingJobs();
    assert.ok(sentEmails.some((m) => m.subject.includes('Pilot Application')), 'Internal pilot email sent');
    assert.ok(sentEmails.some((m) => m.subject.includes('Demo Lead')), 'Internal demo email sent');
    console.log('✅ /api/pilot & /api/demo unit test passed.');
  } finally {
    EmailService.sendEmail = origSendEmail;
    await awaitPendingJobs();
    server.close();
  }
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
