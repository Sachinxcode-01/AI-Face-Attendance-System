'use strict';

const { timingSafeEqualStr, resolveSafePortalRedirect } = require('../policies/authPolicy');
const sessionService = require('../sessions/session.service');
const oauthState = require('./oauth-state.service');
const oauthLinkService = require('./oauth-link.service');
const googleProvider = require('./google.provider');
const googleService = require('./google.service');

function initiateGoogleAuth(req, res) {
  const basePortalOrigin = resolveSafePortalRedirect(req.query.redirect_origin || req.headers.referer);
  const intentMeta = oauthLinkService.resolveLinkIntentCookieMeta(req, 'google', basePortalOrigin);
  const portalOrigin = intentMeta.portalOrigin;
  if (!intentMeta.ok) {
    return res.redirect(`${portalOrigin}/auth/auth-error?error=invalid_oauth_state&provider=google`);
  }
  if (!googleProvider.isGoogleConfigured()) {
    googleService.logGoogleEvent('google_oauth_unconfigured', req);
    return res.redirect(
      intentMeta.linkIntent
        ? oauthLinkService.buildLinkIntentErrorRedirect(portalOrigin, intentMeta.linkIntent, 'oauth_unconfigured', 'google')
        : `${portalOrigin}/auth/auth-error?error=oauth_unconfigured&provider=google`
    );
  }

  const { authUrl, cookiePayload } = googleProvider.buildGoogleAuthSession(req, portalOrigin);
  if (intentMeta.linkIntent) {
    cookiePayload.linkIntent = intentMeta.linkIntent;
  }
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
    const linkIntent = stateCookie?.linkIntent || null;
    oauthState.clearOAuthStateCookie(res);

    const failRedirect = (errCode) => res.redirect(
      linkIntent
        ? oauthLinkService.buildLinkIntentErrorRedirect(portalOrigin, linkIntent, errCode, 'google')
        : `${portalOrigin}/auth/auth-error?error=${errCode}&provider=google`
    );

    try {
      if (req.query.error) {
        googleService.logGoogleEvent('google_oauth_cancelled', req);
        return failRedirect('oauth_cancelled');
      }

      const { code, state } = req.query;
      if (!code || !state || !stateCookie || stateCookie.provider !== 'google' || !timingSafeEqualStr(state, stateCookie.state)) {
        googleService.logGoogleEvent('google_oauth_state_invalid', req);
        return failRedirect('invalid_oauth_state');
      }

      const verified = await googleProvider.exchangeGoogleCodeForIdentity(String(code), stateCookie);
      if (verified.error) {
        googleService.logGoogleEvent('google_oauth_token_invalid', req, { error: verified.error });
        return failRedirect(verified.error);
      }

      if (linkIntent) {
        const linkRes = await oauthLinkService.completeAuthenticatedWebLink({
          provider: 'google',
          providerId: verified.providerId,
          providerEmail: verified.email,
          avatarUrl: verified.picture || null,
          linkIntent,
          req,
          logSecurityEvent,
        });
        if (!linkRes.ok) {
          return failRedirect(linkRes.errorCode || 'oauth_failed');
        }
        return res.redirect(oauthLinkService.buildLinkIntentSuccessRedirect(portalOrigin, linkIntent, 'google'));
      }

      const authResult = await googleService.authenticateGoogleIdentity(verified, req, res, {
        mode: 'web',
        logSecurityEvent,
      });

      if (!authResult.ok) {
        if (authResult.errorCode === 'account_link_required' && authResult.linkPending) {
          return res.redirect(oauthLinkService.buildWebLinkRequiredRedirect({
            portalOrigin,
            provider: 'google',
            linkPending: authResult.linkPending,
          }));
        }
        return failRedirect(authResult.errorCode || 'oauth_failed');
      }

      if (authResult.mfaRequired) {
        return res.redirect(`${portalOrigin}/auth/mfa?token=${encodeURIComponent(authResult.mfaToken)}`);
      }

      res.cookie(sessionService.REFRESH_COOKIE_NAME, authResult.refreshToken, sessionService.refreshCookieOptions(false));
      return res.redirect(oauthLinkService.buildWebSuccessRedirect({
        portalOrigin,
        accessToken: authResult.accessToken,
        email: authResult.userEmail,
        provider: 'google',
      }));
    } catch (err) {
      googleService.logGoogleEvent('google_oauth_callback_error', req, { message: err.message });
      return failRedirect('oauth_failed');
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
