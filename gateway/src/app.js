import {randomUUID} from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import {createProxyMiddleware} from 'http-proxy-middleware';
import {createAuthenticate} from './authenticate.js';
import {buildLimiters} from './rateLimits.js';

// The only requests that need no token. Matched exactly on method and path, so anything unusual
// (a trailing slash, another method) falls back to requiring a token.
const PUBLIC_ROUTES = new Set(['POST /auth/register', 'POST /auth/login', 'POST /auth/staff/login', 'POST /auth/logout']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// A caller may send its own X-Request-Id to trace a request end to end; anything odd is replaced.
const REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

// "/claims" and "/claims/..." but not "/claimsx": a whole path segment.
const under = (prefix) => (path) => path === prefix || path.startsWith(`${prefix}/`);

// claims-service matches routes ignoring case and a trailing slash, so the check-description
// limit must too, or "/claims/check-description/" would fall under the looser /claims limit.
const isCheckDescription = (req) => req.method === 'POST' && req.path.toLowerCase().replace(/\/+$/, '') === '/claims/check-description';

const requestId = (req, res, next) => {
  const incoming = req.get('X-Request-Id');
  const id = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
  req.headers['x-request-id'] = id; // the proxy forwards it to the service
  res.set('X-Request-Id', id);
  next();
};

// Streams the request to the service: path, query, headers and body are forwarded as received,
// after takeSessionToken has run. The gateway never parses bodies, so what the client sent is what the service gets.
const proxyTo = (target, isRoutedHere) =>
  createProxyMiddleware({
    target,
    pathFilter: (path) => isRoutedHere(path),
    changeOrigin: true,
    on: {
      // CORS is decided here, once, for the frontend origin. A service's own CORS headers
      // (e.g. "Access-Control-Allow-Origin: *") would otherwise replace the gateway's.
      proxyRes: (proxyRes) => {
        for (const name of Object.keys(proxyRes.headers)) {
          if (name.startsWith('access-control-')) delete proxyRes.headers[name];
        }
      },
      error: (err, req, res) => {
        console.error(`Proxy to ${target} failed for ${req.method} ${req.url}: ${err.message}`);
        if (res.headersSent) return res.end();
        res.writeHead(502, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({error: 'Service unavailable'}));
      },
    },
  });

// The token travels only in the cookie; services get it as a Bearer header set after verification.
const takeSessionToken = (req, _res, next) => {
  req.sessionToken = req.cookies.access_token;
  delete req.headers.authorization;
  delete req.headers.cookie;
  next();
};

// The request passes through, in order: request id → security headers → CORS → health check →
// 404 for unknown paths → session token → Origin check → per-IP limits on login/register → token check (except public routes)
// → per-user limits on /claims → proxy to the owning service.
// The gateway checks who the caller is; what they may do is decided by each service.
export const createApp = ({getKey, issuer, audience, userServiceUrl, claimsServiceUrl, corsOrigin, limiters = buildLimiters()}) => {
  if (!userServiceUrl) throw new Error('user-service URL is required');
  if (!claimsServiceUrl) throw new Error('claims-service URL is required');
  if (!corsOrigin) throw new Error('CORS origin is required');

  const authenticate = createAuthenticate({getKey, issuer, audience});
  const isAuthPath = under('/auth');
  const isClaimsPath = under('/claims');

  const app = express();

  app.use(requestId);
  app.use(helmet());
  // An array, not a string: the allow-origin header is sent only when the origin matches.
  app.use(cors({origin: [corsOrigin], credentials: true}));
  app.get('/health', (_req, res) => res.json({status: 'ok'}));

  // Only the two services are reachable. Anything else, including user-service's JWKS endpoint,
  // is 404 whether or not the caller has a token.
  app.use((req, res, next) => {
    if (isAuthPath(req.path) || isClaimsPath(req.path)) return next();
    res.status(404).json({error: 'Not found'});
  });

  app.use(cookieParser());
  app.use(takeSessionToken);

  // CSRF: before the limiters, so another site cannot use up a user's quota.
  app.use((req, res, next) => {
    if (SAFE_METHODS.has(req.method) || req.get('Origin') === corsOrigin) return next();
    res.status(403).json({error: 'Request origin not allowed'});
  });

  // Public routes have no user yet, so they are limited per IP. One limiter instance on both
  // login paths means one shared counter.
  app.post(['/auth/login', '/auth/staff/login'], limiters.login);
  app.post('/auth/register', limiters.register);

  app.use((req, res, next) => (PUBLIC_ROUTES.has(`${req.method} ${req.path}`) ? next() : authenticate(req, res, next)));

  // After authentication, so /claims is limited per user and a bad token costs no quota.
  app.use((req, res, next) => {
    if (!isClaimsPath(req.path)) return next();
    const limiter = isCheckDescription(req) ? limiters.checkDescription : limiters.claims;
    return limiter(req, res, next);
  });

  app.use(proxyTo(userServiceUrl, isAuthPath));
  app.use(proxyTo(claimsServiceUrl, isClaimsPath));

  return app;
};
