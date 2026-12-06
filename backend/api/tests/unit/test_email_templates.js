const assert = require('assert');
const dns = require('dns');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const loginOtpTemplate = require('../../src/templates/email/loginOtpTemplate');
const registerOtpTemplate = require('../../src/templates/email/registerOtpTemplate');
const forgotPasswordOtpTemplate = require('../../src/templates/email/forgotPasswordOtpTemplate');
const resetPasswordSuccessTemplate = require('../../src/templates/email/resetPasswordSuccessTemplate');
const welcomeTemplate = require('../../src/templates/email/welcomeTemplate');
const EmailService = require('../../src/services/emailService');

async function runTests() {
  console.log("🧪 --- Running Email Template & Resend Service Unit Tests ---");

  // 1. login OTP template renders logo
  console.log("➡️ Testing Login OTP Template logo rendering...");
  const loginRes = loginOtpTemplate("123456");
  assert.ok(loginRes.html.includes("Email_logo.png"), "Login OTP template should include logo image reference");
  assert.ok(loginRes.html.includes("123456"), "Login OTP template should include OTP");
  console.log("✅ Passed");

  // 2. register OTP template renders OTP block
  console.log("➡️ Testing Register OTP Template OTP block rendering...");
  const registerRes = registerOtpTemplate("654321");
  assert.ok(registerRes.html.includes("654321"), "Register OTP template should include OTP");
  console.log("✅ Passed");

  // 3. forgot password template renders correctly
  console.log("➡️ Testing Forgot Password Template rendering...");
  const forgotRes = forgotPasswordOtpTemplate("987654");
  assert.ok(forgotRes.html.includes("987654"), "Forgot password template should include OTP");
  assert.ok(forgotRes.html.includes("compromised"), "Forgot password template should include security warning");
  console.log("✅ Passed");

  // 4. reset success template renders correctly
  console.log("➡️ Testing Reset Success Template rendering...");
  const resetSuccessRes = resetPasswordSuccessTemplate();
  assert.ok(resetSuccessRes.html.includes("changed successfully"), "Reset success template should render success message");
  console.log("✅ Passed");

  // 5. plain text fallback exists
  console.log("➡️ Testing plain text fallback existence...");
  assert.ok(loginRes.text && loginRes.text.length > 0, "Login OTP should have text fallback");
  assert.ok(registerRes.text && registerRes.text.length > 0, "Register OTP should have text fallback");
  assert.ok(forgotRes.text && forgotRes.text.length > 0, "Forgot password OTP should have text fallback");
  assert.ok(resetSuccessRes.text && resetSuccessRes.text.length > 0, "Reset success should have text fallback");
  const welcomeRes = welcomeTemplate("John Doe");
  assert.ok(welcomeRes.text && welcomeRes.text.length > 0, "Welcome should have text fallback");
  console.log("✅ Passed");

  // 6 & 7 & 8: Resend mock success, mock failure, and onboarding@resend.dev restriction.
  const originalFetch = global.fetch;
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = 'development';
    // 6. Resend mock success
    console.log("➡️ Testing Resend mock success...");
    global.fetch = async (url, options) => {
      assert.strictEqual(url, 'https://api.resend.com/emails');
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "re_mock_123" })
      };
    };
    
    // Set environment variables for the test
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 're_test_key_123';
    process.env.EMAIL_FROM = 'noreply@verified-domain.com';
    process.env.EMAIL_SENDER_NAME = 'Smart Attendance AI';

    const sendResSuccess = await EmailService.sendEmail("recipient@example.com", "Test Subject", "Test text", "Test html");
    assert.strictEqual(sendResSuccess.success, true);
    assert.strictEqual(sendResSuccess.provider, 'resend');
    assert.strictEqual(sendResSuccess.messageId, 're_mock_123');
    console.log("✅ Passed");

    // 7. Resend mock failure
    console.log("➡️ Testing Resend mock failure...");
    global.fetch = async (url, options) => {
      return {
        ok: false,
        status: 400,
        json: async () => ({ message: "Invalid API Key", statusCode: 400 })
      };
    };

    const sendResFail = await EmailService.sendEmail("recipient@example.com", "Test Subject", "Test text", "Test html");
    assert.strictEqual(sendResFail.success, false);
    assert.strictEqual(sendResFail.statusCode, 400);
    assert.strictEqual(sendResFail.message, "Invalid API Key");
    console.log("✅ Passed");

    // 8. onboarding@resend.dev restriction handled
    console.log("➡️ Testing onboarding@resend.dev restriction handling...");
    delete process.env.RESEND_FROM_EMAIL;
    process.env.EMAIL_FROM = 'onboarding@resend.dev';
    
    global.fetch = async (url, options) => {
      return {
        ok: false,
        status: 403,
        json: async () => ({
          message: "You can only send emails to your own email address while in sandbox mode.",
          statusCode: 403
        })
      };
    };

    const sendResRestricted = await EmailService.sendEmail("someone-else@example.com", "Test Subject", "Test text", "Test html");
    assert.strictEqual(sendResRestricted.success, false);
    assert.strictEqual(sendResRestricted.statusCode, 403);
    assert.strictEqual(sendResRestricted.message, "Resend test sender can only send to the account email. Add a verified domain for production.");
    console.log("✅ Passed");

    // 9. Gmail REST API over HTTPS mock success
    console.log("➡️ Testing Gmail REST API over HTTPS...");
    process.env.EMAIL_PROVIDER = 'gmail_api';
    process.env.GMAIL_CLIENT_ID = 'gmail_client_id_test';
    process.env.GMAIL_CLIENT_SECRET = 'gmail_client_secret_test';
    process.env.GMAIL_REFRESH_TOKEN = 'gmail_refresh_token_test';
    process.env.GMAIL_SENDER_EMAIL = 'sender@gmail.com';
    let tokenCalls = 0;
    let gmailCalls = 0;
    global.fetch = async (url, options) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls++;
        return { ok: true, status: 200, json: async () => ({ access_token: 'ya29.mock', expires_in: 3600 }) };
      }
      if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
        gmailCalls++;
        const payload = JSON.parse(options.body);
        assert.ok(payload.raw && !payload.raw.includes('+') && !payload.raw.includes('/'), 'raw payload must be base64url');
        return { ok: true, status: 200, json: async () => ({ id: 'gmail_msg_123' }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
    const gmailRes = await EmailService.sendEmail("recipient@example.com", "Verify OTP", "Code: 654321", "<p>Code: 654321</p>");
    assert.strictEqual(gmailRes.success, true);
    assert.strictEqual(gmailRes.provider, 'gmail_api');
    assert.strictEqual(gmailRes.messageId, 'gmail_msg_123');
    assert.strictEqual(tokenCalls, 1);
    assert.strictEqual(gmailCalls, 1);
    console.log("✅ Passed");

    // 10. SMTP transporter timeout defaults, env overrides, and IPv4-only DNS lookup
    console.log("➡️ Testing SMTP transporter timeouts and IPv4 lookup...");
    const prevSmtpEnv = {
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_GREETING_TIMEOUT_MS: process.env.SMTP_GREETING_TIMEOUT_MS,
      SMTP_SOCKET_TIMEOUT_MS: process.env.SMTP_SOCKET_TIMEOUT_MS,
    };
    const originalDnsLookup = dns.lookup;
    try {
      delete process.env.SMTP_GREETING_TIMEOUT_MS;
      delete process.env.SMTP_SOCKET_TIMEOUT_MS;
      process.env.SMTP_HOST = 'smtp.example.test';

      const defaultTransport = EmailService.getSmtpTransporter();
      assert.strictEqual(defaultTransport.options.greetingTimeout, 30000);
      assert.strictEqual(defaultTransport.options.socketTimeout, 15000);

      process.env.SMTP_GREETING_TIMEOUT_MS = '0';
      process.env.SMTP_SOCKET_TIMEOUT_MS = 'not-a-number';
      const invalidFallbackTransport = EmailService.getSmtpTransporter();
      assert.strictEqual(invalidFallbackTransport.options.greetingTimeout, 30000);
      assert.strictEqual(invalidFallbackTransport.options.socketTimeout, 15000);

      process.env.SMTP_GREETING_TIMEOUT_MS = '45000';
      process.env.SMTP_SOCKET_TIMEOUT_MS = '60000';
      const customTransport = EmailService.getSmtpTransporter();
      assert.strictEqual(customTransport.options.greetingTimeout, 45000);
      assert.strictEqual(customTransport.options.socketTimeout, 60000);

      let lookupArgs = null;
      dns.lookup = (hostname, opts, cb) => {
        lookupArgs = { hostname, opts };
        cb(null, '203.0.113.25', 4);
      };
      const socketOpts = { host: 'smtp.example.test', port: 587 };
      await new Promise((resolve, reject) => {
        customTransport.transporter.getSocket(socketOpts, (err, res) => {
          if (err) return reject(err);
          assert.strictEqual(res, false);
          resolve();
        });
      });
      assert.deepStrictEqual(lookupArgs, { hostname: 'smtp.example.test', opts: { family: 4 } });
      assert.strictEqual(socketOpts.host, '203.0.113.25');
      assert.strictEqual(socketOpts.servername, 'smtp.example.test');
    } finally {
      dns.lookup = originalDnsLookup;
      for (const [k, v] of Object.entries(prevSmtpEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    console.log("✅ Passed");

  } finally {
    global.fetch = originalFetch;
    process.env.NODE_ENV = originalNodeEnv;
  }

  console.log("🏁 All email template and Resend unit tests completed successfully.");
  process.exit(0);
}

runTests().catch(err => {
  console.error("❌ Test suite failed:", err);
  process.exit(1);
});
