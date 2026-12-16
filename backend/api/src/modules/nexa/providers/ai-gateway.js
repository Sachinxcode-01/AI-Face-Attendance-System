'use strict';

const DEFAULT_GATEWAY_ORIGIN = 'https://gateway.ai.cloudflare.com/v1';

function isNonPlaceholder(val) {
  const s = String(val || '').trim();
  return Boolean(s && !s.startsWith('your_') && !s.startsWith('<'));
}

/**
 * Resolves Cloudflare AI Gateway base URLs and auth header for Nexa LLM providers.
 * Gateway routing activates only when both a gateway URL/ID and CF_AI_GATEWAY_TOKEN are configured,
 * ensuring direct provider calls remain working if the gateway token is not yet provisioned.
 */
function resolveAiGatewayConfig(env = process.env) {
  const explicitUrl = String(env.CF_AI_GATEWAY_URL || '').trim().replace(/\/+$/, '');
  const accountId = String(env.CF_ACCOUNT_ID || '').trim();
  const gatewayId = String(env.CF_AI_GATEWAY_ID || '').trim();
  const token = String(env.CF_AI_GATEWAY_TOKEN || '').trim();

  const gatewayUrl = isNonPlaceholder(explicitUrl)
    ? explicitUrl
    : (isNonPlaceholder(accountId) && isNonPlaceholder(gatewayId)
      ? `${DEFAULT_GATEWAY_ORIGIN}/${encodeURIComponent(accountId)}/${encodeURIComponent(gatewayId)}`
      : '');

  const enabled = Boolean(gatewayUrl && isNonPlaceholder(token));

  return {
    enabled,
    gatewayUrl,
    groqBaseUrl: enabled ? `${gatewayUrl}/groq` : '',
    geminiBaseUrl: enabled ? `${gatewayUrl}/google-ai-studio/v1beta` : '',
    headers: enabled ? { 'cf-aig-authorization': `Bearer ${token}` } : {},
  };
}

module.exports = {
  resolveAiGatewayConfig,
};
