import http from 'node:http';
import {SignJWT} from 'jose';

export const ISSUER = 'claims-intake-test';
export const AUDIENCE = 'claims-intake-api-test';
export const ALLOWED_ORIGIN = 'http://localhost:8080';

// A tiny HTTP server standing in for a service. It records every request it receives and
// answers with JSON; a path ending in /missing gets a 404 so error pass-through can be checked.
// `headers` are added to every response.
export const startStub = async (name, {headers = {}} = {}) => {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      calls.push({method: req.method, url: req.url, headers: req.headers, body});
      const missing = req.url.endsWith('/missing');
      res.writeHead(missing ? 404 : 200, {'Content-Type': 'application/json', ...headers});
      res.end(JSON.stringify(missing ? {error: 'Claim not found'} : {service: name, received: body}));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    calls,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
};

// The URL of a port that nothing listens on.
export const deadUrl = async () => {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  await new Promise((resolve) => server.close(resolve));
  return url;
};

// Signs a token shaped like user-service's. Options produce the bad tokens for negative tests.
export const sign = ({sub, ...claims}, privateKey, {alg = 'RS256', expiresAt = '1h', subject = true} = {}) => {
  const jwt = new SignJWT({...claims, ...(subject ? {id: sub} : {})})
    .setProtectedHeader({alg})
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(expiresAt);
  return (subject ? jwt.setSubject(sub) : jwt).sign(privateKey);
};

export const session = (token) => ({Cookie: `access_token=${token}`});
export const fromApp = {Origin: ALLOWED_ORIGIN};
