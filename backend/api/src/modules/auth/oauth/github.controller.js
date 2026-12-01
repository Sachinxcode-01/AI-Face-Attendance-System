'use strict';

const { timingSafeEqualStr, resolveSafePortalRedirect } = require('../policies/authPolicy');
const sessionService = require('../sessions/session.service');
const oauthState = require('./oauth-state.service');
const githubProvider = require('./github.provider');
const githubService = require('./github.service');

function initiateGithubAuth(req, res) {
  const portalOrigin = resolveSafePortalRedirect(req.query.redirect_origin || req.headers.referer);
  if (!githubProvider.isGithubConfigured()) {
    githubService.logGithubEvent('github_oauth_unconfigured', req);
    return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=github`);
  }

  const { authUrl, cookiePayload } = githubProvider.buildGithubAuthSession(req, portalOrigin);
  oauthState.setOAuthStateCookie(res, cookiePayload);
  githubService.logGithubEvent('github_oauth_initiated', req);
  return res.redirect(authUrl);
}

function createGithubCallbackHandler(logSecurityEvent, escapeHtml) {
  return async (req, res) => {
    const stateCookie = oauthState.verifyOAuthStateCookie(
      sessionService.readCookie(req, oauthState.OAUTH_STATE_COOKIE)
    );

    if (stateCookie && stateCookie.provider === 'github') {
      const portalOrigin = stateCookie.portalOrigin || resolveSafePortalRedirect(null);
      oauthState.clearOAuthStateCookie(res);

      try {
        if (req.query.error) {
          githubService.logGithubEvent('github_oauth_cancelled', req);
          return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_cancelled&provider=github`);
        }

        const { code, state } = req.query;
        if (!code || !state || !timingSafeEqualStr(state, stateCookie.state)) {
          githubService.logGithubEvent('github_oauth_state_invalid', req);
          return res.redirect(`${portalOrigin}/auth/auth-error?error=invalid_oauth_state&provider=github`);
        }

        if (!githubProvider.isGithubWebConfigured()) {
          return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=github`);
        }

        const gh = await githubProvider.exchangeGithubCodeForUser(
          String(code),
          process.env.GITHUB_CLIENT_ID,
          process.env.GITHUB_CLIENT_SECRET,
          { redirectUri: stateCookie.redirectUri, codeVerifier: stateCookie.codeVerifier }
        );
        if (gh.error) {
          githubService.logGithubEvent('github_oauth_exchange_failed', req, { errorCode: gh.errorCode });
          return res.redirect(`${portalOrigin}/auth/auth-error?error=${gh.errorCode || 'oauth_failed'}&provider=github`);
        }

        const authResult = await githubService.authenticateGithubIdentity(gh, req, res, {
          mode: 'web',
          logSecurityEvent,
        });

        if (!authResult.ok) {
          return res.redirect(`${portalOrigin}/auth/auth-error?error=${authResult.errorCode || 'oauth_failed'}&provider=github`);
        }

        if (authResult.mfaRequired) {
          return res.redirect(`${portalOrigin}/auth/mfa?token=${encodeURIComponent(authResult.mfaToken)}`);
        }

        res.cookie(sessionService.REFRESH_COOKIE_NAME, authResult.refreshToken, sessionService.refreshCookieOptions(false));
        return res.redirect(`${portalOrigin}/auth/oauth/callback?provider=github`);
      } catch (err) {
        githubService.logGithubEvent('github_oauth_callback_error', req, { message: err.message });
        return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_failed&provider=github`);
      }
    }

    // Legacy mobile manual code copy fallback (strictly HTML-escaped)
    const rawCode = typeof req.query.code === 'string' ? req.query.code : '';
    if (!rawCode || !/^[A-Za-z0-9_-]{4,256}$/.test(rawCode)) {
      return res.status(400).send('Invalid or missing authorization code');
    }
    const safeCode = escapeHtml(rawCode);
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>GitHub Authentication - SmartFace</title>
  <style>
    body { background-color: #0F172A; color: #F8FAFC; font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background-color: #1E293B; border: 1px solid #334155; padding: 30px; border-radius: 16px; max-width: 400px; width: 100%; text-align: center; }
    h2 { color: #38BDF8; margin-top: 0; }
    p { color: #94A3B8; font-size: 14px; line-height: 1.6; }
    .code-box { background-color: #020617; border: 1px solid #475569; padding: 14px; font-size: 18px; font-family: monospace; border-radius: 8px; margin: 20px 0; color: #38BDF8; user-select: all; font-weight: bold; }
    .btn { background-color: #3B82F6; color: white; border: none; padding: 12px 24px; font-size: 14px; font-weight: 600; border-radius: 8px; cursor: pointer; }
    .copied-msg { color: #10B981; font-size: 12px; margin-top: 10px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Authentication Successful</h2>
    <p>Copy the verification code below and paste it back in the SmartFace app to sign in.</p>
    <div class="code-box" id="authCode">${safeCode}</div>
    <button class="btn" onclick="copyCode()">Copy Verification Code</button>
    <div class="copied-msg" id="copiedMsg">Code copied to clipboard!</div>
  </div>
  <script>
    function copyCode() {
      const codeEl = document.getElementById('authCode');
      navigator.clipboard.writeText(codeEl.innerText);
      const msg = document.getElementById('copiedMsg');
      msg.style.display = 'block';
      setTimeout(() => { msg.style.display = 'none'; }, 3000);
    }
  </script>
</body>
</html>`);
  };
}

function createGithubTokenLoginHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const { code } = req.body;
      if (!githubProvider.isGithubWebConfigured()) {
        return res.status(503).json({ detail: 'GitHub Auth is not configured on the server.' });
      }

      const gh = await githubProvider.exchangeGithubCodeForUser(
        code,
        process.env.GITHUB_CLIENT_ID,
        process.env.GITHUB_CLIENT_SECRET
      );
      if (gh.error) {
        return res.status(401).json({ detail: gh.error });
      }

      const authResult = await githubService.authenticateGithubIdentity(gh, req, res, {
        mode: 'api',
        logSecurityEvent,
      });

      if (!authResult.ok) {
        return res.status(authResult.status).json({
          success: false,
          ...(authResult.code ? { code: authResult.code } : {}),
          detail: authResult.detail,
        });
      }

      if (authResult.mfaRequired) {
        return res.json({
          success: true,
          mfa_required: true,
          mfa_token: authResult.mfaToken,
          message: 'Additional verification is required.',
        });
      }

      return res.json(authResult.body);
    } catch (error) {
      githubService.logGithubEvent('github_oauth_login_error', req, { message: error.message });
      return res.status(500).json({ detail: 'Unable to complete GitHub login.' });
    }
  };
}

module.exports = {
  initiateGithubAuth,
  createGithubCallbackHandler,
  createGithubTokenLoginHandler,
};
