'use strict';

const { timingSafeEqualStr, resolveSafePortalRedirect } = require('../policies/authPolicy');
const sessionService = require('../sessions/session.service');
const oauthState = require('./oauth-state.service');
const oauthLinkService = require('./oauth-link.service');
const linkedinProvider = require('./linkedin.provider');
const linkedinService = require('./linkedin.service');

function initiateLinkedinAuth(req, res) {
  const client = String(req.query.client || '').toLowerCase() === 'mobile' ? 'mobile' : 'web';
  const basePortalOrigin = resolveSafePortalRedirect(req.query.redirect_origin || req.headers.referer);
  const intentMeta = oauthLinkService.resolveLinkIntentCookieMeta(req, 'linkedin', basePortalOrigin);
  const portalOrigin = intentMeta.portalOrigin;
  if (!intentMeta.ok) {
    return res.redirect(oauthLinkService.buildClientErrorRedirect({ client, portalOrigin, errorCode: 'invalid_oauth_state', provider: 'linkedin' }));
  }
  if (!linkedinProvider.isLinkedinConfigured()) {
    linkedinService.logLinkedinEvent('linkedin_oauth_unconfigured', req);
    return res.redirect(
      intentMeta.linkIntent
        ? oauthLinkService.buildLinkIntentErrorRedirect(portalOrigin, intentMeta.linkIntent, 'oauth_unconfigured', 'linkedin')
        : oauthLinkService.buildClientErrorRedirect({ client, portalOrigin, errorCode: 'oauth_unconfigured', provider: 'linkedin' })
    );
  }

  const { authUrl, cookiePayload } = linkedinProvider.buildLinkedinAuthSession(req, portalOrigin);
  cookiePayload.client = client;
  if (intentMeta.linkIntent) {
    cookiePayload.linkIntent = intentMeta.linkIntent;
  }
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
    const client = stateCookie?.client || 'web';
    const linkIntent = stateCookie?.linkIntent || null;
    oauthState.clearOAuthStateCookie(res);

    const failRedirect = (errCode) => res.redirect(
      linkIntent
        ? oauthLinkService.buildLinkIntentErrorRedirect(portalOrigin, linkIntent, errCode, 'linkedin')
        : oauthLinkService.buildClientErrorRedirect({ client, portalOrigin, errorCode: errCode, provider: 'linkedin' })
    );

    try {
      if (req.query.error) {
        linkedinService.logLinkedinEvent('linkedin_oauth_cancelled', req);
        return failRedirect('oauth_cancelled');
      }

      const { code, state } = req.query;
      if (!code || !state || !stateCookie || stateCookie.provider !== 'linkedin' || !timingSafeEqualStr(state, stateCookie.state)) {
        linkedinService.logLinkedinEvent('linkedin_oauth_state_invalid', req);
        return failRedirect('invalid_oauth_state');
      }

      if (!linkedinProvider.isLinkedinWebConfigured()) {
        return failRedirect('oauth_unconfigured');
      }

      const li = await linkedinProvider.exchangeLinkedinCodeForUser(
        String(code),
        process.env.LINKEDIN_CLIENT_ID,
        process.env.LINKEDIN_CLIENT_SECRET,
        { redirectUri: stateCookie.redirectUri }
      );
      if (li.error) {
        linkedinService.logLinkedinEvent('linkedin_oauth_exchange_failed', req, { errorCode: li.errorCode });
        return failRedirect(li.errorCode || 'oauth_failed');
      }

      if (linkIntent) {
        const linkRes = await oauthLinkService.completeAuthenticatedWebLink({
          provider: 'linkedin',
          providerId: li.providerId,
          providerEmail: li.email,
          avatarUrl: li.avatarUrl || null,
          linkIntent,
          req,
          logSecurityEvent,
        });
        if (!linkRes.ok) {
          return failRedirect(linkRes.errorCode || 'oauth_failed');
        }
        return res.redirect(oauthLinkService.buildLinkIntentSuccessRedirect(portalOrigin, linkIntent, 'linkedin'));
      }

      const authResult = await linkedinService.authenticateLinkedinIdentity(li, req, res, {
        mode: 'web',
        logSecurityEvent,
      });

      if (!authResult.ok) {
        if (authResult.errorCode === 'account_link_required' && authResult.linkPending) {
          return res.redirect(oauthLinkService.buildClientLinkRequiredRedirect({
            client,
            portalOrigin,
            provider: 'linkedin',
            linkPending: authResult.linkPending,
          }));
        }
        return failRedirect(authResult.errorCode || 'oauth_failed');
      }

      if (authResult.mfaRequired) {
        return res.redirect(oauthLinkService.buildClientMfaRedirect({
          client,
          portalOrigin,
          mfaToken: authResult.mfaToken,
        }));
      }

      if (client !== 'mobile') {
        res.cookie(sessionService.REFRESH_COOKIE_NAME, authResult.refreshToken, sessionService.refreshCookieOptions(false));
      }
      return res.redirect(oauthLinkService.buildClientSuccessRedirect({
        client,
        portalOrigin,
        accessToken: authResult.accessToken,
        email: authResult.userEmail,
        provider: 'linkedin',
      }));
    } catch (err) {
      linkedinService.logLinkedinEvent('linkedin_oauth_callback_error', req, { message: err.message });
      return failRedirect('oauth_failed');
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
