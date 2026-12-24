import {errors, jwtVerify} from 'jose';

// The same verification claims-service does. The services share no code, so this small piece
// is copied on purpose: each service checks tokens itself and trusts nothing from the gateway.

// Errors that mean "the key set could not be fetched", as opposed to "this token is bad".
// jose raises a plain JOSEError (ERR_JOSE_GENERIC) when the JWKS endpoint answers with a
// non-200 status or unreadable JSON; anything that is not a JOSEError (e.g. a refused
// connection) also comes from the fetch.
const KEY_SET_UNAVAILABLE = new Set(['ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID', 'ERR_JOSE_GENERIC']);

const isKeySetUnavailable = (err) => !(err instanceof errors.JOSEError) || KEY_SET_UNAVAILABLE.has(err.code);

// getKey is a public key (tests) or createRemoteJWKSet(...) pointing at user-service's JWKS.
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

    if (typeof payload.sub !== 'string' || payload.sub === '') {
      return res.status(401).json({error: 'Invalid token'});
    }

    // Used only to key the per-user rate limits. The gateway makes no role decisions.
    req.user = {id: payload.sub, role: payload.role};
    next();
  };
};
