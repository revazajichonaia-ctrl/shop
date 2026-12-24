import * as Sentry from '@sentry/browser';

// Error monitoring. The DSN is public by design (it only allows sending events).
// Errors only: no replay, no tracing, no personal data (names/phones/addresses).
const dsn = import.meta.env.VITE_SENTRY_DSN;

if (dsn && import.meta.env.PROD) {
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) { delete event.request.cookies; delete event.request.headers; }
      delete event.user;
      return event;
    },
  });
}

export const report = (err) => { try { Sentry.captureException(err); } catch { /* ignore */ } };
