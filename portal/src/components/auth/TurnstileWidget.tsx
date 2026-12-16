'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TURNSTILE_SITEKEY } from '@/lib/constants';

export type TurnstileAction = 'login' | 'signup';

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface TurnstileWidgetProps {
  action: TurnstileAction;
  onTokenChange: (token: string) => void;
  theme?: 'light' | 'dark' | 'auto';
  className?: string;
}

type TurnstileWidgetId = string;
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: 'light' | 'dark' | 'auto';
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => TurnstileWidgetId;
  reset: (widgetId: TurnstileWidgetId) => void;
  remove?: (widgetId: TurnstileWidgetId) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __sfTurnstileOnLoad?: () => void;
  }
}

const SCRIPT_BASE_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
const SCRIPT_URL = `${SCRIPT_BASE_URL}?render=explicit&onload=__sfTurnstileOnLoad`;
const SCRIPT_LOAD_TIMEOUT_MS = 10_000;

let scriptLoadPromise: Promise<TurnstileApi> | null = null;

function ensureTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile requires a browser environment'));
  }
  if (typeof window.turnstile?.render === 'function') {
    return Promise.resolve(window.turnstile);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<TurnstileApi>((resolve, reject) => {
    let settled = false;
    let pollTimer: number | undefined;
    let timeoutTimer: number | undefined;

    const cleanup = () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer);
    };

    const finishSuccess = () => {
      if (settled) return;
      if (typeof window.turnstile?.render !== 'function') return;
      settled = true;
      cleanup();
      resolve(window.turnstile);
    };

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      scriptLoadPromise = null;
      reject(err);
    };

    // Cloudflare invokes __sfTurnstileOnLoad once explicit render() is fully initialized.
    window.__sfTurnstileOnLoad = finishSuccess;

    let script = document.querySelector<HTMLScriptElement>(`script[src^="${SCRIPT_BASE_URL}"]`);
    const onLoad = () => finishSuccess();
    const onError = () => finishError(new Error('Failed to load Turnstile script'));

    if (!script) {
      script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
    }

    pollTimer = window.setInterval(finishSuccess, 150);
    timeoutTimer = window.setTimeout(() => {
      finishError(new Error('Turnstile script load timed out'));
    }, SCRIPT_LOAD_TIMEOUT_MS);
  });

  return scriptLoadPromise;
}

export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget({ action, onTokenChange, theme = 'dark', className = '' }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<TurnstileWidgetId | null>(null);
    const onTokenChangeRef = useRef(onTokenChange);
    onTokenChangeRef.current = onTokenChange;

    const [loadError, setLoadError] = useState(false);
    const [retryCount, setRetryCount] = useState(0);

    const reset = useCallback(() => {
      onTokenChangeRef.current('');
      if (typeof window !== 'undefined' && window.turnstile && widgetIdRef.current !== null) {
        try {
          window.turnstile.reset(widgetIdRef.current);
        } catch {
          // ignore reset failures when widget is unmounted
        }
      }
    }, []);

    useImperativeHandle(ref, () => ({ reset }), [reset]);

    const handleRetry = useCallback(() => {
      if (typeof window !== 'undefined') {
        if (window.turnstile?.remove && widgetIdRef.current !== null) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
        }
        document.querySelectorAll(`script[src^="${SCRIPT_BASE_URL}"]`).forEach((el) => el.remove());
      }
      scriptLoadPromise = null;
      onTokenChangeRef.current('');
      setLoadError(false);
      setRetryCount((c) => c + 1);
    }, []);

    useEffect(() => {
      if (!TURNSTILE_SITEKEY) {
        setLoadError(true);
        return;
      }

      let cancelled = false;
      setLoadError(false);

      ensureTurnstileScript()
        .then((turnstile) => {
          if (cancelled || !containerRef.current || widgetIdRef.current !== null) return;
          try {
            widgetIdRef.current = turnstile.render(containerRef.current, {
              sitekey: TURNSTILE_SITEKEY,
              action,
              theme,
              callback: (token: string) => {
                onTokenChangeRef.current(token);
                setLoadError(false);
              },
              'expired-callback': () => {
                onTokenChangeRef.current('');
              },
              'error-callback': () => {
                onTokenChangeRef.current('');
                setLoadError(true);
              },
            });
          } catch {
            setLoadError(true);
          }
        })
        .catch(() => {
          if (!cancelled) {
            onTokenChangeRef.current('');
            setLoadError(true);
          }
        });

      return () => {
        cancelled = true;
        onTokenChangeRef.current('');
        if (typeof window !== 'undefined' && window.turnstile?.remove && widgetIdRef.current !== null) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
        }
      };
    }, [action, theme, retryCount]);

    return (
      <div className={`flex flex-col items-center justify-center py-1 ${className}`.trim()}>
        <div ref={containerRef} className="min-h-[65px] min-w-[300px]" />
        {loadError && (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-center">
            <p className="font-mono text-[11px] text-red-400">
              Security widget failed to load. Disable ad/script blockers and retry.
            </p>
            <button
              type="button"
              onClick={handleRetry}
              className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-hi hover:bg-white/10 transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    );
  }
);
