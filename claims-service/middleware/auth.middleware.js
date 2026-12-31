import {createRemoteJWKSet, errors, jwtVerify} from 'jose';

// Errors that mean "the key set could not be fetched", as opposed to "this token is bad".
// jose raises a plain JOSEError (ERR_JOSE_GENERIC) only when the JWKS endpoint answers with
// a non-200 status or unreadable JSON; anything that is not a JOSEError (e.g. a refused
// connection) also comes from the fetch.
const KEY_SET_UNAVAILABLE = new Set(['ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID', 'ERR_JOSE_GENERIC']);

const isKeySetUnavailable = (err) => !(err instanceof errors.JOSEError) || KEY_SET_UNAVAILABLE.has(err.code);

// Verifies the bearer token itself (no trust in gateway headers) and sets req.user from its claims.
export const createAuthenticate = ({getKey, issuer, audience}) => {
  if (!issuer) throw new Error('JWT issuer is required');
  if (!audience) throw new Error('JWT audience is required');

  return async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return res.status(401).json({error: 'No token'});

    let payload;
    try {
      ({payload} = await jwtVerify(header.slice('Bearer '.length).trim(), getKey, {
        algorithms: ['RS256'],
        issuer,
        audience,
      }));
    } catch (err) {
      if (isKeySetUnavailable(err)) {
        console.error('Could not load the token signing keys:', err.message);
        return res.status(503).json({error: 'Authentication service unavailable'});
      }
      return res.status(401).json({error: 'Invalid token'});
    }

    // Every ownership check uses the user id, so a token that names no user is not accepted,
    // even when its signature is valid. A missing or unknown role is left to requireRole (403).
    if (typeof payload.sub !== 'string' || payload.sub === '') {
      return res.status(401).json({error: 'Invalid token'});
    }

    req.user = {id: payload.sub, email: payload.email, role: payload.role};
    next();
  };
};

let envAuthenticate;

// The service's real authenticator: public keys come from user-service's JWKS endpoint.
// jose caches the key set and refetches it when a token names an unknown key id.
// Built on first use, so importing this module needs no environment.
export const authenticate = (req, res, next) => {
  if (!envAuthenticate) {
    const {JWKS_URL, JWT_ISSUER, JWT_AUDIENCE} = process.env;
    if (!JWKS_URL) throw new Error('JWKS_URL is not set');
    envAuthenticate = createAuthenticate({
      getKey: createRemoteJWKSet(new URL(JWKS_URL), {timeoutDuration: 5000}),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  }
  return envAuthenticate(req, res, next);
};
