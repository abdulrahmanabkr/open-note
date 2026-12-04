import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

interface TurnstileWidgetOptions {
  sitekey: string;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  appearance?: 'always' | 'execute' | 'interaction-only';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
  'timeout-callback'?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileWidgetOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileSettings {
  enabled: boolean;
  siteKey: string;
}

interface PublicConfig {
  turnstile?: TurnstileSettings;
}

const SCRIPT_ID = 'cloudflare-turnstile-script';
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let configPromise: Promise<TurnstileSettings> | null = null;
let scriptPromise: Promise<void> | null = null;

/** Loads the public runtime config once and caches the result. */
export function loadTurnstileSettings(): Promise<TurnstileSettings> {
  if (!configPromise) {
    configPromise = api
      .get<PublicConfig>('/config')
      .then((data) => data.turnstile ?? { enabled: false, siteKey: '' })
      .catch(() => {
        // Allow a later attempt to succeed after a transient network error.
        configPromise = null;
        return { enabled: false, siteKey: '' };
      });
  }
  return configPromise;
}

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => {
        scriptPromise = null;
        reject(new Error('Could not load Cloudflare Turnstile.'));
      },
      { once: true },
    );
    if (!existing) document.head.appendChild(script);
  });

  return scriptPromise;
}

interface TurnstileFieldProps {
  action: string;
  onToken: (token: string) => void;
  /** Change this value to clear the widget after a failed submit. */
  resetSignal?: number;
}

/**
 * Renders a Cloudflare Turnstile challenge when the API reports that bot
 * protection is enabled. It renders nothing while protection is dormant, so
 * the same forms work before and after the keys are added.
 */
export function TurnstileField({ action, onToken, resetSignal = 0 }: TurnstileFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onToken });
  callbacksRef.current = { onToken };

  const [settings, setSettings] = useState<TurnstileSettings | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    loadTurnstileSettings().then((value) => {
      if (active) setSettings(value);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!settings?.enabled || !settings.siteKey || !containerRef.current) return;

    let cancelled = false;
    setLoadError(false);
    // A new widget means any token from the previous action is no longer valid.
    callbacksRef.current.onToken('');

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetRef.current = window.turnstile.render(containerRef.current, {
          sitekey: settings.siteKey,
          action,
          theme: 'auto',
          size: 'flexible',
          appearance: 'always',
          callback: (token) => callbacksRef.current.onToken(token),
          'expired-callback': () => callbacksRef.current.onToken(''),
          'error-callback': () => callbacksRef.current.onToken(''),
          'timeout-callback': () => callbacksRef.current.onToken(''),
        });
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });

    return () => {
      cancelled = true;
      if (widgetRef.current && window.turnstile) {
        window.turnstile.remove(widgetRef.current);
        widgetRef.current = null;
      }
    };
  }, [settings, action]);

  useEffect(() => {
    if (resetSignal > 0 && widgetRef.current && window.turnstile) {
      window.turnstile.reset(widgetRef.current);
      callbacksRef.current.onToken('');
    }
  }, [resetSignal]);

  if (!settings?.enabled) return null;

  if (loadError) {
    return (
      <p className="turnstile-field turnstile-field--error" role="alert">
        The bot check could not load. Refresh the page and try again.
      </p>
    );
  }

  return <div className="turnstile-field" ref={containerRef} />;
}
