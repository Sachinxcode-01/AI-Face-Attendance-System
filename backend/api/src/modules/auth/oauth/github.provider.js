'use strict';

function resolveGithubRedirectUri(req) {
  if (process.env.GITHUB_REDIRECT_URI) return process.env.GITHUB_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}/api/v1/auth/github/callback`;
}

async function exchangeGithubCodeForUser(code, client_id, client_secret, options = {}) {
  const tokenBody = { client_id, client_secret, code };
  if (options.redirectUri) tokenBody.redirect_uri = options.redirectUri;
  if (options.codeVerifier) tokenBody.code_verifier = options.codeVerifier;

  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(tokenBody),
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || tokenData.error || !tokenData.access_token) {
    return { error: 'GitHub authentication failed.' };
  }

  const accessToken = tokenData.access_token;
  const userResponse = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'smartface-attendance-api' },
  });
  if (!userResponse.ok) {
    return { error: 'Failed to retrieve GitHub user profile.' };
  }
  const userData = await userResponse.json();

  // Always verify email ownership via /user/emails (handles private emails safely)
  let verifiedEmail = null;
  const emailsResponse = await fetch('https://api.github.com/user/emails', {
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'smartface-attendance-api' },
  });
  if (emailsResponse.ok) {
    const emailsData = await emailsResponse.json();
    if (Array.isArray(emailsData)) {
      const primaryVerified = emailsData.find((e) => e.primary && e.verified) || emailsData.find((e) => e.verified);
      verifiedEmail = primaryVerified ? String(primaryVerified.email).trim().toLowerCase() : null;
    }
  }

  if (!verifiedEmail) {
    return { error: 'Could not retrieve a verified email address from GitHub.' };
  }

  return {
    providerId: userData.id ? String(userData.id) : null,
    email: verifiedEmail,
    name: userData.name || userData.login || 'GitHub User',
    avatarUrl: userData.avatar_url || null,
  };
}

module.exports = {
  resolveGithubRedirectUri,
  exchangeGithubCodeForUser,
};
