'use strict';

const { timingSafeEqualStr, resolveSafePortalRedirect } = require('../policies/authPolicy');
const sessionService = require('../sessions/session.service');
const oauthState = require('./oauth-state.service');
const linkedinProvider = require('./linkedin.provider');
const linkedinService = require('./linkedin.service');

function initiateLinkedinAuth(req, res) {
  const portalOrigin = resolveSafePortalRedirect(req.query.redirect_origin || req.headers.referer);
  if (!linkedinProvider.isLinkedinConfigured()) {
    linkedinService.logLinkedinEvent('linkedin_oauth_unconfigured', req);
    return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=linkedin`);
  }

  const { authUrl, cookiePayload } = linkedinProvider.buildLinkedinAuthSession(req, portalOrigin);
  oauthState.setOAuthStateCookie(res, cookiePayload);
  linkedinService.logLinkedinEvent('linkedin_oauth_initiated', req);
  return res.redirect(authUrl);
}

function createLinkedinCallbackHandler(logSecurityEvent) {
  return async (req, res) => {
    const stateCookie = oauthState.verifyOAuthStateCookie(
      sessionService.readCookie(req, oauthState.OAUTH_STATE_COOKIE)
    );
    const portalOrigin = stateCookie?.portalOrigin || resolveSafePortalRedirect(null);
    oauthState.clearOAuthStateCookie(res);

    try {
      if (req.query.error) {
        linkedinService.logLinkedinEvent('linkedin_oauth_cancelled', req);
        return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_cancelled&provider=linkedin`);
      }

      const { code, state } = req.query;
      if (!code || !state || !stateCookie || stateCookie.provider !== 'linkedin' || !timingSafeEqualStr(state, stateCookie.state)) {
        linkedinService.logLinkedinEvent('linkedin_oauth_state_invalid', req);
        return res.redirect(`${portalOrigin}/auth/auth-error?error=invalid_oauth_state&provider=linkedin`);
      }

      if (!linkedinProvider.isLinkedinWebConfigured()) {
        return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=linkedin`);
      }

      const li = await linkedinProvider.exchangeLinkedinCodeForUser(
        String(code),
        process.env.LINKEDIN_CLIENT_ID,
        process.env.LINKEDIN_CLIENT_SECRET,
        { redirectUri: stateCookie.redirectUri }
      );
      if (li.error) {
        linkedinService.logLinkedinEvent('linkedin_oauth_exchange_failed', req, { errorCode: li.errorCode });
        return res.redirect(`${portalOrigin}/auth/auth-error?error=${li.errorCode || 'oauth_failed'}&provider=linkedin`);
      }

      const authResult = await linkedinService.authenticateLinkedinIdentity(li, req, res, {
        mode: 'web',
        logSecurityEvent,
      });

      if (!authResult.ok) {
        return res.redirect(`${portalOrigin}/auth/auth-error?error=${authResult.errorCode || 'oauth_failed'}&provider=linkedin`);
      }

      if (authResult.mfaRequired) {
        return res.redirect(`${portalOrigin}/auth/mfa?token=${encodeURIComponent(authResult.mfaToken)}`);
      }

      res.cookie(sessionService.REFRESH_COOKIE_NAME, authResult.refreshToken, sessionService.refreshCookieOptions(false));
      return res.redirect(`${portalOrigin}/auth/oauth/callback?provider=linkedin`);
    } catch (err) {
      linkedinService.logLinkedinEvent('linkedin_oauth_callback_error', req, { message: err.message });
      return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_failed&provider=linkedin`);
    }
  };
}

function createLinkedinTokenLoginHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const { code, redirect_uri } = req.body;
      if (!linkedinProvider.isLinkedinWebConfigured()) {
        return res.status(503).json({ detail: 'LinkedIn Auth is not configured on the server.' });
      }

      const li = await linkedinProvider.exchangeLinkedinCodeForUser(
        code,
        process.env.LINKEDIN_CLIENT_ID,
        process.env.LINKEDIN_CLIENT_SECRET,
        { redirectUri: redirect_uri || linkedinProvider.resolveLinkedinRedirectUri(req) }
      );
      if (li.error) {
        return res.status(401).json({ detail: li.error });
      }

      const authResult = await linkedinService.authenticateLinkedinIdentity(li, req, res, {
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
      linkedinService.logLinkedinEvent('linkedin_oauth_login_error', req, { message: error.message });
      return res.status(500).json({ detail: 'Unable to complete LinkedIn login.' });
    }
  };
}

module.exports = {
  initiateLinkedinAuth,
  createLinkedinCallbackHandler,
  createLinkedinTokenLoginHandler,
};
