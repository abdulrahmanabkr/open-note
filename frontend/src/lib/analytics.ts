import type { Analytics } from 'firebase/analytics';

/**
 * Firebase Analytics is optional. It only initialises when the public web-app
 * config is present, so local development and builds without Firebase keep
 * working exactly as before.
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
};

export const analyticsConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId &&
    firebaseConfig.measurementId,
);

export type AnalyticsParams = Record<string, string | number | boolean | undefined>;

/**
 * DebugView only shows events from a browser that has analytics debug mode
 * enabled. Support both the URL flag and a persisted localStorage flag so a
 * normal session can be opted in without changing the production build.
 */
function detectDebugMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('debug_mode') ?? params.get('debug');
    if (requested === 'true' || requested === '1') return true;
    return (
      window.localStorage.getItem('debug_mode') === 'true' ||
      window.localStorage.getItem('opennote:analytics-debug') === 'true'
    );
  } catch {
    return false;
  }
}

export const analyticsDebugMode = detectDebugMode();

/**
 * DebugView only lists hits that themselves carry `debug_mode`. gtag's
 * config-level flag is not reliably copied onto hits (and Firebase's wrapper
 * can drop it), so add it to every event while debug mode is on. Outside
 * debug mode the params are returned untouched.
 */
function withDebugParams(params?: AnalyticsParams): AnalyticsParams | undefined {
  return analyticsDebugMode ? { ...(params ?? {}), debug_mode: true } : params;
}

let analyticsPromise: Promise<Analytics | null> | null = null;

/**
 * Loads the SDK lazily so the Firebase chunk is only downloaded when analytics
 * is configured. Repeated calls share the same initialisation promise.
 */
function loadAnalytics(): Promise<Analytics | null> {
  if (!analyticsConfigured) {
    if (analyticsDebugMode) {
      // eslint-disable-next-line no-console
      console.info('[analytics] disabled: the Firebase config is missing.');
    }
    return Promise.resolve(null);
  }

  if (!analyticsPromise) {
    analyticsPromise = (async () => {
      try {
        const [{ initializeApp, getApps, getApp }, { initializeAnalytics, isSupported }] = await Promise.all([
          import('firebase/app'),
          import('firebase/analytics'),
        ]);

        if (!(await isSupported())) {
          if (analyticsDebugMode) {
            // eslint-disable-next-line no-console
            console.info('[analytics] not supported in this browser.');
          }
          return null;
        }

        const app = getApps().some((candidate) => candidate.name === 'opennote')
          ? getApp('opennote')
          : initializeApp(
              {
                apiKey: firebaseConfig.apiKey,
                authDomain: firebaseConfig.authDomain,
                projectId: firebaseConfig.projectId,
                storageBucket: firebaseConfig.storageBucket,
                messagingSenderId: firebaseConfig.messagingSenderId,
                appId: firebaseConfig.appId,
                measurementId: firebaseConfig.measurementId,
              },
              'opennote',
            );

        // The SPA reports its own page views, so disable the automatic one.
        const analytics = initializeAnalytics(app, {
          config: {
            send_page_view: false,
            ...(analyticsDebugMode ? { debug_mode: true } : {}),
          },
        });
        if (analyticsDebugMode) {
          // eslint-disable-next-line no-console
          console.info('[analytics] Firebase Analytics is ready in debug mode.');
        }
        return analytics;
      } catch (error) {
        // Analytics must never break the app. Ad blockers and unsupported
        // browsers land here and are treated as "analytics unavailable".
        // eslint-disable-next-line no-console
        console.warn('[analytics] Firebase Analytics could not start:', (error as Error).message);
        return null;
      }
    })();
  }

  return analyticsPromise;
}

/** Records a custom event. Safe to call even when analytics is disabled. */
export function trackEvent(name: string, params?: AnalyticsParams): void {
  const eventParams = withDebugParams(params);
  void loadAnalytics().then(async (analytics) => {
    if (analyticsDebugMode) {
      // eslint-disable-next-line no-console
      console.info('[analytics] event', name, eventParams ?? {});
    }
    if (!analytics) return;
    try {
      const { logEvent } = await import('firebase/analytics');
      logEvent(analytics, name, eventParams);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`[analytics] could not log "${name}":`, (error as Error).message);
    }
  });
}

/** Records a client-side route change as a page_view event. */
export function trackPageView(path: string): void {
  void loadAnalytics().then(async (analytics) => {
    if (analyticsDebugMode) {
      // eslint-disable-next-line no-console
      console.info('[analytics] page_view', path);
    }
    if (!analytics) return;
    try {
      const { logEvent } = await import('firebase/analytics');
      logEvent(
        analytics,
        'page_view',
        withDebugParams({
          page_path: path,
          page_location: window.location.href,
          page_title: document.title,
        }),
      );
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('[analytics] could not log page_view:', (error as Error).message);
    }
  });
}
