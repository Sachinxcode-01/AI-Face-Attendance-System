'use strict';

const { timingSafeEqualStr, resolveSafePortalRedirect } = require('../policies/authPolicy');
const sessionService = require('../sessions/session.service');
const oauthState = require('./oauth-state.service');
const googleProvider = require('./google.provider');
const googleService = require('./google.service');

function initiateGoogleAuth(req, res) {
  const portalOrigin = resolveSafePortalRedirect(req.query.redirect_origin || req.headers.referer);
  if (!googleProvider.isGoogleConfigured()) {
    googleService.logGoogleEvent('google_oauth_unconfigured', req);
    return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=google`);
  }

  const { authUrl, cookiePayload } = googleProvider.buildGoogleAuthSession(req, portalOrigin);
  oauthState.setOAuthStateCookie(res, cookiePayload);
  googleService.logGoogleEvent('google_oauth_initiated', req);
  return res.redirect(authUrl);
}

function createGoogleCallbackHandler(logSecurityEvent) {
  return async (req, res) => {
    const stateCookie = oauthState.verifyOAuthStateCookie(
      sessionService.readCookie(req, oauthState.OAUTH_STATE_COOKIE)
    );
    const portalOrigin = stateCookie?.portalOrigin || resolveSafePortalRedirect(null);
    oauthState.clearOAuthStateCookie(res);

    try {
      if (req.query.error) {
        googleService.logGoogleEvent('google_oauth_cancelled', req);
        return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_cancelled&provider=google`);
      }

      const { code, state } = req.query;
      if (!code || !state || !stateCookie || stateCookie.provider !== 'google' || !timingSafeEqualStr(state, stateCookie.state)) {
        googleService.logGoogleEvent('google_oauth_state_invalid', req);
        return res.redirect(`${portalOrigin}/auth/auth-error?error=invalid_oauth_state&provider=google`);
      }

      const verified = await googleProvider.exchangeGoogleCodeForIdentity(String(code), stateCookie);
      if (verified.error) {
        googleService.logGoogleEvent('google_oauth_token_invalid', req, { error: verified.error });
        return res.redirect(`${portalOrigin}/auth/auth-error?error=${verified.error}&provider=google`);
      }

      const authResult = await googleService.authenticateGoogleIdentity(verified, req, res, {
        mode: 'web',
        logSecurityEvent,
      });

      if (!authResult.ok) {
        return res.redirect(`${portalOrigin}/auth/auth-error?error=${authResult.errorCode || 'oauth_failed'}&provider=google`);
      }

      if (authResult.mfaRequired) {
        return res.redirect(`${portalOrigin}/auth/mfa?token=${encodeURIComponent(authResult.mfaToken)}`);
      }

      res.cookie(sessionService.REFRESH_COOKIE_NAME, authResult.refreshToken, sessionService.refreshCookieOptions(false));
      return res.redirect(`${portalOrigin}/auth/oauth/callback?provider=google`);
    } catch (err) {
      googleService.logGoogleEvent('google_oauth_callback_error', req, { message: err.message });
      return res.redirect(`${portalOrigin}/auth/auth-error?error=oauth_failed&provider=google`);
    }
  };
}

function createGoogleTokenLoginHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const { idToken } = req.body;
      if (!idToken) {
        return res.status(400).json({ detail: 'Google idToken is required' });
      }

      let verified;
      try {
        verified = await googleProvider.verifyGoogleIdToken(idToken);
      } catch (err) {
        googleService.logGoogleEvent('google_oauth_token_verification_failed', req, { message: err.message });
        return res.status(401).json({ detail: 'Google token verification failed.' });
      }

      if (verified.error) {
        return res.status(verified.status).json({ success: false, detail: verified.detail });
      }

      const authResult = await googleService.authenticateGoogleIdentity(verified, req, res, {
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
      googleService.logGoogleEvent('google_oauth_login_error', req, { message: error.message });
      return res.status(500).json({ detail: 'Unable to complete Google login.' });
    }
  };
}

module.exports = {
  initiateGoogleAuth,
  createGoogleCallbackHandler,
  createGoogleTokenLoginHandler,
};
