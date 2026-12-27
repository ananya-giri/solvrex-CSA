import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createStore } from './db/index.js';
import { createMailer } from './mailer.js';
import {
  HttpError, forbidden, unauthorized, notFound,
  parseCookies, readJson, sendJson, serveStatic, COOKIE,
} from './http.js';
import { sha256 } from './security.js';
import { registerAuth } from './routes/auth.js';
import { registerClient } from './routes/client.js';
import { registerIntern } from './routes/intern.js';
import { registerLead } from './routes/lead.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

class RateLimiter {
  constructor() {
    this.hits = new Map();
  }
  count(key, windowMs, now) {
    const arr = (this.hits.get(key) || []).filter((t) => t > now - windowMs);
    this.hits.set(key, arr);
    return arr.length;
  }
  add(key, now) {
    const arr = this.hits.get(key) || [];
    arr.push(now);
    this.hits.set(key, arr);
  }
  clear(key) {
    this.hits.delete(key);
  }
}

export function createApp(config, { store: injectedStore, mailer: injectedMailer, fetchImpl } = {}) {
  const store = injectedStore || createStore(config, { fetchImpl });
  const mailer = injectedMailer || createMailer(config, { fetchImpl });
  const limiter = new RateLimiter();
  const routes = [];

  // Route modules keep their original registration contract:
  // add(method, pattern, opts, handler) with handler(ctx). The adapter below
  // mounts each entry on Express and rebuilds the exact same ctx, so
  // server/routes/*.js needed no changes.
  const add = (method, pattern, opts, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([A-Za-z]+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    routes.push({ method, pattern, re, keys, opts, handler });
  };

  const deps = { store, mailer, config, limiter };
  add('GET', '/api/health', { role: null }, (ctx) => sendJson(ctx.res, 200, { ok: true, status: 'healthy', dataSource: store.kind, ...(config.dataSourceFallback ? { dataSourceFallback: config.dataSourceFallback } : {}) }));
  registerAuth(add, deps);
  registerClient(add, deps);
  registerIntern(add, deps);
  registerLead(add, deps);

  async function authenticate(req) {
    const token = parseCookies(req.headers.cookie || '')[COOKIE];
    if (!token) return null;
    const session = await store.get('sessions', sha256(token));
    if (!session) return null;
    if (new Date(session.expiresAt) <= config.now()) {
      await store.remove('sessions', session.id);
      return null;
    }
    const user = await store.get('users', session.userId);
    if (!user || user.active === false) return null;
    return { user, session };
  }

  function clientIp(req) {
    if (config.trustProxy) {
      const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (xf) return xf;
    }
    return req.socket.remoteAddress || 'unknown';
  }

  // Everything the old hand-rolled dispatcher did before calling a handler:
  // CSRF origin/sec-fetch checks, JSON content-type gate, auth + role +
  // mustChangePassword checks, body parsing, ctx construction.
  async function dispatch(route, req, res) {
    const url = new URL(req.url, 'http://localhost');
    const mutating = req.method !== 'GET' && req.method !== 'HEAD';
    if (mutating) {
      // CSRF defence in depth (cookie is also SameSite=Strict)
      const origin = req.headers.origin;
      if (origin) {
        let ok = false;
        try {
          const expectedHost = config.trustProxy && req.headers['x-forwarded-host']
            ? String(req.headers['x-forwarded-host']).split(',')[0].trim()
            : req.headers.host;
          ok = new URL(origin).host === expectedHost;
        } catch {}
        if (!ok) throw forbidden('Cross-origin request blocked.');
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') throw forbidden('Cross-origin request blocked.');
      const ct = String(req.headers['content-type'] || '');
      const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'];
      if (hasBody && !ct.startsWith('application/json')) throw new HttpError(415, 'Send JSON.', 'unsupported_media_type');
    }

    const ctx = {
      req, res, params: req.params, config, store, mailer, limiter,
      query: Object.fromEntries(url.searchParams),
      body: {},
      user: null,
      session: null,
      ip: clientIp(req),
      now: () => config.now(),
    };

    const { role } = route.opts; // null = public, 'any' = any signed-in user, or a specific role
    if (role) {
      const auth = await authenticate(req);
      if (!auth) throw unauthorized();
      ctx.user = auth.user;
      ctx.session = auth.session;
      if (role !== 'any' && auth.user.role !== role) throw forbidden();
      if (auth.user.mustChangePassword && !route.opts.allowMustChange) {
        throw new HttpError(403, 'You must change your temporary password first.', 'password_change_required');
      }
    }
    if (mutating) {
      // Intern application create/edit carries a base64 resume PDF (max 5 MB).
      const big = /^\/api\/intern\/applications(\/|$)/.test(req.url.split('?')[0]);
      ctx.body = await readJson(req, big ? 8_000_000 : 200_000);
    }
    await route.handler(ctx);
  }

  const app = express();
  app.disable('x-powered-by');
  // Preserve the old dispatcher's exact matching: paths are case-sensitive and
  // a trailing slash does not match (e.g. /api/health/ is an unknown route).
  app.set('case sensitive routing', true);
  app.set('strict routing', true);

  app.use((req, res, next) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (config.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  // Mount every registered route. app.all + an explicit method check keeps the
  // old 404-vs-405 distinction (and HEAD/OPTIONS behaviour) instead of
  // Express's automatic HEAD/OPTIONS handling; a method mismatch falls
  // through to the next pattern, exactly like the old route scan.
  for (const route of routes) {
    app.all(route.pattern, (req, res, next) => {
      if (req.method !== route.method) return next();
      dispatch(route, req, res).catch(next);
    });
  }

  app.use((req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const pathMatched = routes.some((r) => r.re.test(url.pathname));
      return next(pathMatched
        ? new HttpError(405, 'Method not allowed.', 'method_not_allowed')
        : notFound('Unknown API route.'));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
    // Serve the built React app (client/dist). In development, run the Vite
    // dev server instead (npm run dev:client), which proxies /api here.
    const staticDir = CLIENT_DIST_DIR;
    if (serveStatic(staticDir, url.pathname, res)) return;
    // SPA fallback (hash routing is used, so only "/" is expected)
    if (!path.extname(url.pathname) && serveStatic(staticDir, '/index.html', res)) return;
    return sendJson(res, 404, { error: 'Not found.' });
  });

  // Same error shape as before: { error, code, details? }.
  app.use((err, req, res, next) => {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) {
      return sendJson(res, err.status, { error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) });
    }
    console.error('[error]', req.method, req.url, err);
    sendJson(res, 500, { error: 'Something went wrong. Please try again.', code: 'internal' });
  });

  const server = http.createServer(app);

  return {
    server,
    store,
    config,
    listen: (port = config.port, host = config.host) =>
      new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await store.close?.();
    },
  };
}
