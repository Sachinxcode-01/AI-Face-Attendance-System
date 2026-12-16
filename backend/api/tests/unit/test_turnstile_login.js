'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.TURNSTILE_FORCE_IN_TEST = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_turnstile_secret_key_32_chars_min';
process.env.TURNSTILE_SECRET = 'test-turnstile-secret';
process.env.TURNSTILE_HOSTNAMES = 'localhost,ai-face-attendance-system.kalinganavarsachin.workers.dev';

const { verifyTurnstile } = require('../../src/middleware/turnstile');

async function postJson(baseUrl, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function run() {
  console.log('=== RUNNING TURNSTILE LOGIN VERIFICATION SUITE ===');

  const app = express();
  app.use(express.json());
  app.post('/auth/login-password', verifyTurnstile('login'), (_req, res) => {
    res.status(200).json({ success: true, surface: 'web-login' });
  });
  app.post('/auth/register', verifyTurnstile('signup'), (_req, res) => {
    res.status(201).json({ success: true, surface: 'web-register' });
  });
  app.post('/demo-env/launch-session', verifyTurnstile('login'), (_req, res) => {
    res.status(200).json({ success: true, surface: 'demo-login' });
  });
  app.post('/auth/mobile/login-password', (_req, res) => {
    res.status(200).json({ success: true, surface: 'mobile-login' });
  });
  app.post('/auth/mobile/register', (_req, res) => {
    res.status(201).json({ success: true, surface: 'mobile-register' });
  });

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const origFetch = global.fetch;

  try {
    // 1. Missing token -> 403
    {
      const r = await postJson(baseUrl, '/auth/login-password', { email: 'a@b.com', password: 'pw' });
      assert.strictEqual(r.status, 403, 'Missing Turnstile token must return 403');
    }

    // 2. Oversized token -> 403
    {
      const r = await postJson(baseUrl, '/demo-env/launch-session', {
        role: 'student',
        'cf-turnstile-response': 'x'.repeat(2049),
      });
      assert.strictEqual(r.status, 403, 'Oversized Turnstile token must return 403');
    }

    // 3. Siteverify failure / action mismatch / hostname mismatch / network failure -> 403
    const cases = [
      { name: 'success=false', payload: { success: false, 'error-codes': ['invalid-input-response'] } },
      { name: 'action mismatch', payload: { success: true, action: 'signup', hostname: 'localhost' } },
      { name: 'hostname mismatch', payload: { success: true, action: 'login', hostname: 'evil.example.com' } },
    ];

    for (const tc of cases) {
      global.fetch = async (url, opts) => {
        if (String(url).startsWith('https://challenges.cloudflare.com/')) {
          return new Response(JSON.stringify(tc.payload), { status: 200 });
        }
        return origFetch(url, opts);
      };
      const r = await postJson(baseUrl, '/auth/login-password', {
        'cf-turnstile-response': 'valid-looking-token',
      });
      assert.strictEqual(r.status, 403, `Case ${tc.name} must fail closed with 403`);
    }

    // 4. Network error during siteverify -> 403 (fail closed)
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://challenges.cloudflare.com/')) {
        throw new Error('network down');
      }
      return origFetch(url, opts);
    };
    {
      const r = await postJson(baseUrl, '/auth/login-password', {
        'cf-turnstile-response': 'valid-looking-token',
      });
      assert.strictEqual(r.status, 403, 'Network error during siteverify must fail closed with 403');
    }

    // 5. Valid siteverify response -> 200 on login-password/demo-env (action=login) and 201 on register (action=signup),
    //    and reject cross-action replay ('login' token on /auth/register or 'signup' token on /auth/login-password)
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://challenges.cloudflare.com/')) {
        const body = opts?.body instanceof URLSearchParams ? opts.body.get('response') : '';
        const action = body === 'valid-signup-token' ? 'signup' : 'login';
        return new Response(
          JSON.stringify({
            success: true,
            action,
            hostname: 'ai-face-attendance-system.kalinganavarsachin.workers.dev',
          }),
          { status: 200 }
        );
      }
      return origFetch(url, opts);
    };
    {
      const r1 = await postJson(baseUrl, '/auth/login-password', {
        'cf-turnstile-response': 'valid-token-1',
      });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.data?.surface, 'web-login');

      const r2 = await postJson(baseUrl, '/demo-env/launch-session', {
        role: 'student',
        'cf-turnstile-response': 'valid-token-2',
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.data?.surface, 'demo-login');

      const r3 = await postJson(baseUrl, '/auth/register', {
        'cf-turnstile-response': 'valid-signup-token',
      });
      assert.strictEqual(r3.status, 201);
      assert.strictEqual(r3.data?.surface, 'web-register');

      const cross1 = await postJson(baseUrl, '/auth/register', {
        'cf-turnstile-response': 'valid-token-1',
      });
      assert.strictEqual(cross1.status, 403, 'Login token must be rejected on /auth/register');

      const cross2 = await postJson(baseUrl, '/auth/login-password', {
        'cf-turnstile-response': 'valid-signup-token',
      });
      assert.strictEqual(cross2.status, 403, 'Signup token must be rejected on /auth/login-password');
    }

    // 6. Mobile dedicated endpoints work without browser Turnstile token
    {
      const rLogin = await postJson(baseUrl, '/auth/mobile/login-password', {
        email: 'a@b.com',
        password: 'pw',
      });
      assert.strictEqual(rLogin.status, 200);
      assert.strictEqual(rLogin.data?.surface, 'mobile-login');

      const rReg = await postJson(baseUrl, '/auth/mobile/register', {
        email: 'a@b.com',
        password: 'pw',
      });
      assert.strictEqual(rReg.status, 201);
      assert.strictEqual(rReg.data?.surface, 'mobile-register');
    }

    console.log('  ✅ All Turnstile middleware & route gate checks passed');
  } finally {
    global.fetch = origFetch;
    await new Promise((r) => server.close(r));
  }
}

run().catch((err) => {
  console.error('❌ Turnstile test failed:', err);
  process.exit(1);
});
