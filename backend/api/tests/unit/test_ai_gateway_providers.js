'use strict';

const assert = require('assert');

process.env.NODE_ENV = 'test';

const { resolveAiGatewayConfig } = require('../../src/modules/nexa/providers/ai-gateway');
const { createGroqClient } = require('../../src/modules/nexa/providers/groq.provider');
const geminiProvider = require('../../src/modules/nexa/providers/gemini.provider');

async function run() {
  console.log('=== RUNNING CLOUDFLARE AI GATEWAY PROVIDER TESTS ===');

  // 1. Disabled when token missing or placeholder
  {
    const off1 = resolveAiGatewayConfig({ CF_ACCOUNT_ID: 'acct1', CF_AI_GATEWAY_ID: 'smartface-nexa' });
    assert.strictEqual(off1.enabled, false);
    assert.strictEqual(off1.groqBaseUrl, '');
    assert.strictEqual(off1.geminiBaseUrl, '');

    const off2 = resolveAiGatewayConfig({
      CF_ACCOUNT_ID: 'acct1',
      CF_AI_GATEWAY_ID: 'smartface-nexa',
      CF_AI_GATEWAY_TOKEN: 'your_token',
    });
    assert.strictEqual(off2.enabled, false);
  }

  // 2. Enabled via accountId + gatewayId + token
  {
    const on = resolveAiGatewayConfig({
      CF_ACCOUNT_ID: 'e3463054b334ccd2057706da33786c78',
      CF_AI_GATEWAY_ID: 'smartface-nexa',
      CF_AI_GATEWAY_TOKEN: 'cf-aig-secret-token',
    });
    assert.strictEqual(on.enabled, true);
    assert.strictEqual(
      on.groqBaseUrl,
      'https://gateway.ai.cloudflare.com/v1/e3463054b334ccd2057706da33786c78/smartface-nexa/groq'
    );
    assert.strictEqual(
      on.geminiBaseUrl,
      'https://gateway.ai.cloudflare.com/v1/e3463054b334ccd2057706da33786c78/smartface-nexa/google-ai-studio/v1beta'
    );
    assert.deepStrictEqual(on.headers, { 'cf-aig-authorization': 'Bearer cf-aig-secret-token' });
  }

  // 3. Enabled via explicit CF_AI_GATEWAY_URL
  {
    const on = resolveAiGatewayConfig({
      CF_AI_GATEWAY_URL: 'https://gateway.ai.cloudflare.com/v1/acct/gw/',
      CF_AI_GATEWAY_TOKEN: 'tok123',
    });
    assert.strictEqual(on.enabled, true);
    assert.strictEqual(on.groqBaseUrl, 'https://gateway.ai.cloudflare.com/v1/acct/gw/groq');
  }

  // 4. Groq client configuration
  {
    const gwClient = createGroqClient({
      GROQ_API_KEY: 'gsk_test_key',
      CF_ACCOUNT_ID: 'acct1',
      CF_AI_GATEWAY_ID: 'smartface-nexa',
      CF_AI_GATEWAY_TOKEN: 'tok_gw',
    });
    assert.strictEqual(
      gwClient.baseURL,
      'https://gateway.ai.cloudflare.com/v1/acct1/smartface-nexa/groq'
    );

    const directClient = createGroqClient({
      GROQ_API_KEY: 'gsk_test_key',
      CF_ACCOUNT_ID: 'acct1',
      CF_AI_GATEWAY_ID: 'smartface-nexa',
      CF_AI_GATEWAY_TOKEN: '',
    });
    assert.strictEqual(directClient.baseURL, 'https://api.groq.com');
  }

  // 5. Gemini fetch routing (mocked fetch)
  const origFetch = global.fetch;
  const origEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_BASE_URL: process.env.GEMINI_BASE_URL,
    CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
    CF_AI_GATEWAY_ID: process.env.CF_AI_GATEWAY_ID,
    CF_AI_GATEWAY_TOKEN: process.env.CF_AI_GATEWAY_TOKEN,
  };

  try {
    process.env.GEMINI_API_KEY = 'AIza_test_key';
    delete process.env.GEMINI_BASE_URL;
    process.env.CF_ACCOUNT_ID = 'acct1';
    process.env.CF_AI_GATEWAY_ID = 'smartface-nexa';
    process.env.CF_AI_GATEWAY_TOKEN = 'tok_gem';

    let captured = null;
    global.fetch = async (url, opts) => {
      captured = { url: String(url), headers: opts?.headers || {} };
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Hello from gateway' }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 },
        }),
        { status: 200 }
      );
    };

    const res = await geminiProvider.generate({
      messages: [{ role: 'user', content: 'Hi' }],
    });
    assert.strictEqual(res.text, 'Hello from gateway');
    assert.ok(
      captured.url.startsWith('https://gateway.ai.cloudflare.com/v1/acct1/smartface-nexa/google-ai-studio/v1beta/models/'),
      `Expected gateway URL, got ${captured.url}`
    );
    assert.strictEqual(captured.headers['cf-aig-authorization'], 'Bearer tok_gem');

    // Direct fallback when token is unset
    process.env.CF_AI_GATEWAY_TOKEN = '';
    await geminiProvider.generate({
      messages: [{ role: 'user', content: 'Hi' }],
    });
    assert.ok(
      captured.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/'),
      `Expected direct Gemini URL, got ${captured.url}`
    );
    assert.strictEqual(captured.headers['cf-aig-authorization'], undefined);

    console.log('  ✅ All Cloudflare AI Gateway provider tests passed');
  } finally {
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

run().catch((err) => {
  console.error('❌ AI Gateway provider test failed:', err);
  process.exit(1);
});
