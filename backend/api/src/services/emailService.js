const dns = require('dns');
const net = require('net');
const dotenv = require('dotenv');
const path = require('path');
const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const loginOtpTemplate = require('../templates/email/loginOtpTemplate');
const registerOtpTemplate = require('../templates/email/registerOtpTemplate');
const forgotPasswordOtpTemplate = require('../templates/email/forgotPasswordOtpTemplate');
const resetPasswordSuccessTemplate = require('../templates/email/resetPasswordSuccessTemplate');
const welcomeTemplate = require('../templates/email/welcomeTemplate');

let cachedGmailToken = { token: null, expiresAt: 0, cacheKey: '' };

function extractPlainEmail(address) {
  const raw = String(address || '').trim();
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

function buildRawMime({ from, to, subject, text, html }) {
  return new Promise((resolve, reject) => {
    const mail = new MailComposer({ from, to, subject, text, html });
    mail.compile().build((err, message) => {
      if (err) return reject(err);
      resolve(
        Buffer.from(message)
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '')
      );
    });
  });
}

async function getGmailAccessToken({ clientId, clientSecret, refreshToken }) {
  const cacheKey = `${clientId}:${refreshToken.slice(-8)}`;
  if (cachedGmailToken.token && cachedGmailToken.cacheKey === cacheKey && Date.now() < cachedGmailToken.expiresAt) {
    return cachedGmailToken.token;
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth token refresh failed (${res.status})`);
  }

  const ttlMs = Math.max(60, Number(data.expires_in || 3599) - 60) * 1000;
  cachedGmailToken = { token: data.access_token, expiresAt: Date.now() + ttlMs, cacheKey };
  return data.access_token;
}

function parsePositiveTimeoutMs(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

class EmailService {
  static getClient() {
    const { BrevoClient } = require('@getbrevo/brevo');
    return new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
  }

  static getSmtpTransporter() {
    const host = process.env.SMTP_HOST || process.env.SMTP_SERVER || 'smtp.gmail.com';
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER || process.env.EMAIL_USER;
    const pass = process.env.SMTP_PASS || process.env.EMAIL_PASSWORD;
    const greetingTimeout = parsePositiveTimeoutMs(process.env.SMTP_GREETING_TIMEOUT_MS, 30000);
    const socketTimeout = parsePositiveTimeoutMs(process.env.SMTP_SOCKET_TIMEOUT_MS, 15000);
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout,
      socketTimeout,
      family: 4,
      // Nodemailer 9.x resolveHostname() ignores options.family and merges A+AAAA records; force IPv4 here.
      getSocket(options, callback) {
        if (net.isIP(host) === 4) {
          options.host = host;
          return setImmediate(() => callback(null, false));
        }
        dns.lookup(host, { family: 4 }, (err, address) => {
          if (err || !address) {
            return callback(err || new Error(`Failed to resolve IPv4 address for SMTP host: ${host}`));
          }
          options.host = address;
          if (!options.servername && !net.isIP(host)) {
            options.servername = host;
          }
          callback(null, false);
        });
      },
    });
  }

  static async sendEmail(param1, param2, param3, param4) {
    let to, subject, html, text;
    if (typeof param1 === 'object' && param1 !== null && !Array.isArray(param1)) {
      to = param1.to;
      subject = param1.subject;
      html = param1.html;
      text = param1.text;
    } else {
      to = param1;
      subject = param2;
      text = param3;
      html = param4;
    }

    const provider = (process.env.EMAIL_PROVIDER || 'resend').toLowerCase().trim();
    const emailSenderName = process.env.EMAIL_SENDER_NAME || process.env.EMAIL_FROM_NAME || 'Smart Attendance AI';
    const resendFrom = process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM || process.env.EMAIL_FROM_ADDRESS || 'noreply@smartface.pro';
    const plainFromEmail = extractPlainEmail(
      process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.EMAIL_USER || resendFrom
    );

    if (process.env.NODE_ENV === 'test' || provider === 'test') {
      console.log(`[Email Mock] to: ${to} | subject: ${subject}`);
      return {
        success: true,
        provider: "mock",
        messageId: "mock-message-id",
        status: "sent"
      };
    }

    if (provider === 'gmail_api' || provider === 'gmail') {
      const clientId = (process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
      const clientSecret = (process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();
      const refreshToken = (process.env.GMAIL_REFRESH_TOKEN || '').trim();
      if (!clientId || !clientSecret || !refreshToken) {
        console.error('[EmailService] Provider: Gmail API | Error: GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, or GMAIL_REFRESH_TOKEN is missing.');
        return {
          success: false,
          provider: 'gmail_api',
          statusCode: 401,
          message: 'Gmail API OAuth credentials are missing',
        };
      }
      const fromAddress = extractPlainEmail(
        process.env.GMAIL_SENDER_EMAIL || process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_FROM || process.env.EMAIL_USER || ''
      );
      if (!fromAddress) {
        console.error('[EmailService] Provider: Gmail API | Error: GMAIL_SENDER_EMAIL/EMAIL_FROM is missing.');
        return {
          success: false,
          provider: 'gmail_api',
          statusCode: 400,
          message: 'Gmail sender email is missing',
        };
      }
      try {
        const accessToken = await getGmailAccessToken({ clientId, clientSecret, refreshToken });
        const raw = await buildRawMime({
          from: `${emailSenderName} <${fromAddress}>`,
          to,
          subject,
          text,
          html,
        });
        const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
          signal: AbortSignal.timeout(15000),
        });
        const data = await response.json();
        const maskedEmail = String(to || '').replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);
        if (!response.ok) {
          const errMsg = data?.error?.message || `Gmail API error (${response.status})`;
          console.error(`[EmailService] Provider: Gmail API | Status Code: ${response.status} | Error Message: ${errMsg} | Recipient: ${maskedEmail}`);
          return {
            success: false,
            provider: 'gmail_api',
            statusCode: response.status,
            message: errMsg,
          };
        }
        return {
          success: true,
          provider: 'gmail_api',
          messageId: data.id || 'gmail-sent',
          status: 'sent',
        };
      } catch (err) {
        const maskedEmail = String(to || '').replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);
        console.error(`[EmailService] Provider: Gmail API | Error: ${err.message} | Recipient: ${maskedEmail}`);
        return {
          success: false,
          provider: 'gmail_api',
          statusCode: 500,
          message: err.message,
        };
      }
    }

    if (provider === 'smtp') {
      const smtpUser = process.env.SMTP_USER || process.env.EMAIL_USER;
      const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_PASSWORD;
      if (!smtpUser || !smtpPass) {
        console.error('[EmailService] Provider: SMTP | Error: SMTP_USER/EMAIL_USER or SMTP_PASS/EMAIL_PASSWORD is missing.');
        return {
          success: false,
          provider: 'smtp',
          statusCode: 401,
          message: 'SMTP credentials are missing',
        };
      }
      try {
        const transporter = this.getSmtpTransporter();
        const fromAddress = extractPlainEmail(process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_FROM || smtpUser);
        const info = await transporter.sendMail({
          from: `${emailSenderName} <${fromAddress}>`,
          to,
          subject,
          text,
          html,
        });
        return {
          success: true,
          provider: 'smtp',
          messageId: info.messageId || 'smtp-sent',
          status: 'sent',
        };
      } catch (err) {
        const maskedEmail = String(to || '').replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);
        console.error(`[EmailService] Provider: SMTP | Error: ${err.message} | Recipient: ${maskedEmail}`);
        return {
          success: false,
          provider: 'smtp',
          statusCode: 500,
          message: err.message,
        };
      }
    }

    if (provider === 'resend') {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey || apiKey.trim() === '' || apiKey === 'your_resend_api_key') {
        console.error("[EmailService] Provider: Resend | Error: RESEND_API_KEY is missing or invalid.");
        return {
          success: false,
          provider: "resend",
          statusCode: 401,
          message: "RESEND_API_KEY is missing or invalid"
        };
      }

      // Format from field appropriately
      let fromField = resendFrom;
      if (!resendFrom.includes('<')) {
        fromField = `${emailSenderName} <${resendFrom}>`;
      }

      const isTestSender = resendFrom.includes('onboarding@resend.dev');

      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: fromField,
            to: [to],
            subject: subject,
            html: html,
            text: text
          })
        });

        const data = await response.json();
        const maskedEmail = to.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);

        if (!response.ok) {
          const statusCode = response.status;
          let errMsg = data.message || 'Unknown Resend error';

          // If EMAIL_FROM uses onboarding@resend.dev, allow only Resend account email for testing
          // and return clean error for other recipients.
          if (isTestSender) {
            errMsg = "Resend test sender can only send to the account email. Add a verified domain for production.";
          }

          console.error(`[EmailService] Provider: Resend | Status Code: ${statusCode} | Error Message: ${errMsg} | Recipient: ${maskedEmail}`);
          
          return {
            success: false,
            provider: "resend",
            statusCode: statusCode,
            message: errMsg
          };
        }

        return {
          success: true,
          provider: "resend",
          messageId: data.id || "unknown",
          status: "sent"
        };
      } catch (err) {
        const maskedEmail = to.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);
        let errMsg = err.message;
        if (isTestSender) {
          errMsg = "Resend test sender can only send to the account email. Add a verified domain for production.";
        }
        console.error(`[EmailService] Provider: Resend | Status Code: 500 | Error Message: ${errMsg} | Recipient: ${maskedEmail}`);
        return {
          success: false,
          provider: "resend",
          statusCode: 500,
          message: errMsg
        };
      }
    } else {
      // Fallback to Brevo
      const brevoKey = process.env.BREVO_API_KEY;
      if (!brevoKey || brevoKey.trim() === '') {
        return {
          success: false,
          provider: "brevo",
          statusCode: 401,
          message: "BREVO_API_KEY is missing and provider is set to brevo"
        };
      }
      try {
        const client = this.getClient();
        await client.transactionalEmails.sendTransacEmail({
          sender: { name: emailSenderName, email: plainFromEmail },
          to: [{ email: to }],
          subject: subject,
          textContent: text,
          htmlContent: html,
        });
        return {
          success: true,
          provider: "brevo",
          messageId: "brevo-success",
          status: "sent"
        };
      } catch (error) {
        const statusCode = error.statusCode || error.status || 500;
        const errMsg = error.body?.message || error.message || 'Unknown Brevo error';
        const maskedEmail = to.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(b.length) + c);
        console.error(`[EmailService] Provider: Brevo | Status Code: ${statusCode} | Error Message: ${errMsg} | Recipient: ${maskedEmail}`);
        return {
          success: false,
          provider: "brevo",
          statusCode: statusCode,
          message: errMsg
        };
      }
    }
  }

  static async sendRegistrationSuccess(email, name) {
    const template = welcomeTemplate(name);
    const res = await this.sendEmail(email, template.subject, template.text, template.html);
    return res.success;
  }

  static async sendOtp(email, otp, type = 'login') {
    let template;
    if (type === 'forgot_password' || type === 'password_reset') {
      template = forgotPasswordOtpTemplate(otp);
    } else if (type === 'register') {
      template = registerOtpTemplate(otp);
    } else {
      template = loginOtpTemplate(otp);
    }

    const res = await this.sendEmail(email, template.subject, template.text, template.html);
    return res.success;
  }

  static async sendResetPasswordSuccess(email) {
    const template = resetPasswordSuccessTemplate();
    const res = await this.sendEmail(email, template.subject, template.text, template.html);
    return res.success;
  }

  static async sendIntruderAlert(adminEmail, timestamp, location) {
    const subject = "🚨 AttendAI SECURITY ALERT: Unauthorized Access Detected";
    
    const textBody = `SECURITY THREAT LEVEL: HIGH\n\nAn unauthorized intruder attempt was flagged at ${timestamp} on Location/Camera ${location}.\nPlease log in to the administrator portal to review threat intelligence logs immediately.\n\nAttendAI Security Grid`;

    const htmlBody = `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AttendAI Intruder Alert</title>
    <style>
        body { background-color: #0A0E21; color: #FFFFFF; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; }
        .container { max-width: 500px; margin: 40px auto; background: linear-gradient(135deg, #1C0A0A 0%, #0F0505 100%); border: 2px solid #EF4444; border-radius: 20px; overflow: hidden; box-shadow: 0 0 30px rgba(239, 68, 68, 0.3); }
        .header { background: #EF4444; color: #000000; padding: 20px; text-align: center; font-weight: 800; font-size: 20px; letter-spacing: 2px; }
        .content { padding: 30px; text-align: center; }
        .alert-box { background: rgba(239, 68, 68, 0.05); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 12px; padding: 20px; margin: 20px 0; text-align: left; }
        .alert-item { margin-bottom: 10px; font-size: 14px; color: #FCA5A5; }
        .cta-btn { background: #EF4444; color: #FFFFFF !important; padding: 14px 28px; font-weight: bold; text-decoration: none; border-radius: 10px; display: inline-block; margin-top: 15px; box-shadow: 0 5px 15px rgba(239, 68, 68, 0.4); }
        .footer { background: #0F0505; padding: 15px; text-align: center; font-size: 11px; color: #7F1D1D; border-top: 1px solid rgba(239, 68, 68, 0.1); }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">🚨 INTRUSION ALERT DETECTION</div>
        <div class="content">
            <h3 style="color: #EF4444; margin-top: 0;">Unrecognized Identity Pattern Flagged</h3>
            <p style="color: #E2E8F0; font-size: 14px; line-height: 1.5;">Our smart neural video analytics stream has captured an unauthorized face recognition scan trying to authenticate credentials.</p>
            <div class="alert-box">
                <div class="alert-item"><strong>🕒 System Timestamp:</strong> ${timestamp}</div>
                <div class="alert-item"><strong>📹 Device / Node ID:</strong> Location ${location}</div>
                <div class="alert-item"><strong>⚠️ Severity:</strong> High (Intruder Profile)</div>
            </div>
            <a href="https://attendai.campus/admin" class="cta-btn">Access Security Control Grid</a>
        </div>
        <div class="footer">
            <p>AttendAI Tactical Defense Systems. Automated threat mitigation is active.</p>
        </div>
    </div>
</body>
</html>`;

    await this.sendEmail(adminEmail, subject, textBody, htmlBody);
  }

  static async sendLeaveStatusUpdate(email, status, remarks) {
    const subject = `AttendAI Leave Management: Request ${status}`;
    
    const textBody = `AttendAI Leave Authorization System\n\nYour leave request has been evaluated and updated to: ${status}.\nRemarks: ${remarks}\n\nReview details on your mobile student portal.`;

    const isApproved = status.toUpperCase() === 'APPROVED';
    const htmlBody = `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AttendAI Leave Update</title>
    <style>
        body { background-color: #0A0E21; color: #FFFFFF; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 0; padding: 0; }
        .container { max-width: 500px; margin: 40px auto; background: linear-gradient(135deg, #1A1F38 0%, #0F142C 100%); border: 1px solid rgba(255, 215, 0, 0.2); border-radius: 20px; overflow: hidden; box-shadow: 0 15px 35px rgba(0, 0, 0, 0.5); }
        .header { background: #050714; padding: 25px; text-align: center; border-bottom: 2px solid #FFD700; }
        .logo { color: #FFD700; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; margin: 0; }
        .content { padding: 35px 30px; }
        .status-badge { display: inline-block; padding: 8px 18px; font-weight: bold; font-size: 14px; border-radius: 20px; margin-bottom: 20px; background: ${isApproved ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'}; color: ${isApproved ? '#10B981' : '#EF4444'}; border: 1px solid ${isApproved ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}; }
        .remarks-box { background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 15px; margin: 20px 0; color: #E2E8F0; font-size: 14px; }
        .footer { background: #050714; padding: 20px; text-align: center; font-size: 11px; color: #718096; border-top: 1px solid rgba(255, 255, 255, 0.05); }
    </style>
</head>
<body>
    <div class="container">
        <div class="header"><h1 class="logo">⚡ AttendAI ACADEMICS</h1></div>
        <div class="content">
            <h3 style="color: #FFFFFF; margin-top: 0; font-weight: 600;">Leave Application Decision</h3>
            <p style="color: #A0AEC0; font-size: 14px; margin-bottom: 10px;">The Academic Administration Board has updated the status of your authorization request:</p>
            <div class="status-badge">${status.toUpperCase()}</div>
            <div class="remarks-box">
                <strong>📝 Administrator Remarks:</strong><br>
                <span style="font-style: italic; color: #CBD5E0; display: inline-block; margin-top: 8px;">"${remarks}"</span>
            </div>
            <p style="color: #718096; font-size: 12px; margin-top: 25px; line-height: 1.4;">Please refer to your mobile application's leave log for full detailed breakdown and any academic rescheduling.</p>
        </div>
        <div class="footer"><p>© 2026 AttendAI Academic Operations Center</p></div>
    </div>
</body>
</html>`;

    await this.sendEmail(email, subject, textBody, htmlBody);
  }

  static async sendSuspiciousLoginAlert(email, ip, timestamp) {
    const subject = "⚠️ SECURITY ALERT: Suspicious Login Detected";
    const textBody = `Hello,\n\nA suspicious login attempt was detected on your SmartFace AI account.\nIP Address: ${ip}\nTime: ${timestamp}\n\nIf this wasn't you, please reset your password immediately or contact campus support.\n\nBest regards,\nSmartFace Security Team`;
    await this.sendEmail(email, subject, textBody, textBody);
  }

  static async sendNewDeviceLoginAlert(email, device, ip, timestamp) {
    const subject = "📱 SECURITY ALERT: New Device Login";
    const textBody = `Hello,\n\nYour SmartFace AI account was logged into from a new device.\nDevice: ${device}\nIP Address: ${ip}\nTime: ${timestamp}\n\nIf this was you, you can safely ignore this email. If not, revoke this session from your active devices profile screen immediately.\n\nBest regards,\nSmartFace Security Team`;
    await this.sendEmail(email, subject, textBody, textBody);
  }
}

module.exports = EmailService;
