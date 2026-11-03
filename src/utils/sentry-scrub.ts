// Strip credentials and bodies from Sentry events before they leave the process.
const SENSITIVE = /^(authorization|cookie|set-cookie|x-api-key)$/i;

export function scrub<T extends { request?: { headers?: Record<string, unknown>; cookies?: unknown; data?: unknown } }>(event: T): T {
  const req = event?.request;
  if (!req) return event;
  if (req.headers) for (const k of Object.keys(req.headers)) if (SENSITIVE.test(k)) req.headers[k] = '[Filtered]';
  delete req.cookies;
  delete req.data;
  return event;
}
