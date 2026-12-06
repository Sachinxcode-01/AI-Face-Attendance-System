'use strict';

const assert = require('assert');
const http = require('http');
const {
  DEFAULT_INTERVAL_MS,
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  resolveKeepAliveUrl,
  resolveKeepAliveIntervalMs,
  pingHealth,
  startKeepAlive,
} = require('../../src/jobs/keepAlive');

async function runTests() {
  // 1. URL resolution from RENDER_EXTERNAL_URL and KEEP_ALIVE_URL
  assert.strictEqual(
    resolveKeepAliveUrl({ RENDER_EXTERNAL_URL: 'https://smartface.onrender.com' }),
    'https://smartface.onrender.com/health/live'
  );
  assert.strictEqual(
    resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'https://smartface.onrender.com/api/v1/health/live' }),
    'https://smartface.onrender.com/api/v1/health/live'
  );
  assert.strictEqual(resolveKeepAliveUrl({ KEEP_ALIVE_URL: 'ftp://invalid.example.com' }), null);
  assert.strictEqual(resolveKeepAliveUrl({}), null);

  // 2. Interval resolution and lower/upper-bound clamping
  assert.strictEqual(resolveKeepAliveIntervalMs({}), DEFAULT_INTERVAL_MS);
  assert.strictEqual(resolveKeepAliveIntervalMs({ KEEP_ALIVE_INTERVAL_MS: '5000' }), MIN_INTERVAL_MS);
  assert.strictEqual(resolveKeepAliveIntervalMs({ KEEP_ALIVE_INTERVAL_MS: '300000' }), 300000);
  assert.strictEqual(resolveKeepAliveIntervalMs({ KEEP_ALIVE_INTERVAL_MS: '3000000000' }), MAX_INTERVAL_MS);

  // 3. Disabled in test environment or when KEEP_ALIVE_ENABLED=false
  const disabledInTest = startKeepAlive({
    env: { NODE_ENV: 'test', RENDER_EXTERNAL_URL: 'https://smartface.onrender.com' },
  });
  assert.strictEqual(disabledInTest.active, false);

  const disabledByFlag = startKeepAlive({
    env: { NODE_ENV: 'production', KEEP_ALIVE_ENABLED: 'false', RENDER_EXTERNAL_URL: 'https://smartface.onrender.com' },
  });
  assert.strictEqual(disabledByFlag.active, false);

  // 4. Live HTTP ping round-trip against local /health/live server
  let hits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/health/live') {
      hits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'live' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const warnings = [];
    const logs = [];
    const handle = startKeepAlive({
      env: { NODE_ENV: 'production', RENDER_EXTERNAL_URL: baseUrl, KEEP_ALIVE_INTERVAL_MS: '60000' },
      logger: { log: (m) => logs.push(m), warn: (m) => warnings.push(m) },
    });

    assert.strictEqual(handle.active, true);
    assert.strictEqual(handle.targetUrl, `${baseUrl}/health/live`);
    assert.strictEqual(logs.length, 1);

    await handle.pingNow();
    assert.strictEqual(hits, 1);
    assert.strictEqual(warnings.length, 0);

    const failRes = await pingHealth(`${baseUrl}/missing`);
    assert.strictEqual(failRes.ok, false);
    assert.strictEqual(failRes.status, 404);

    // 5. Unused response body is cancelled before returning for both ok and non-ok responses
    for (const [okVal, statusVal] of [[true, 200], [false, 503]]) {
      let cancelled = false;
      let abortedDuringCancel = true;
      const res = await pingHealth(`${baseUrl}/health/live`, async (_url, opts) => ({
        ok: okVal,
        status: statusVal,
        body: {
          cancel: async () => {
            cancelled = true;
            abortedDuringCancel = opts.signal.aborted;
          },
        },
      }));
      assert.strictEqual(res.ok, okVal);
      assert.strictEqual(res.status, statusVal);
      assert.strictEqual(cancelled, true);
      assert.strictEqual(abortedDuringCancel, false);
    }

    handle.stop();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('✅ All keep-alive health monitor unit tests passed!');
}

runTests().catch((err) => {
  console.error('❌ Keep-alive unit test failed:', err);
  process.exit(1);
});
