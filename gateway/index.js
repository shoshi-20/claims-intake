import 'dotenv/config';
import {createRemoteJWKSet} from 'jose';
import {createApp} from './src/app.js';

const REQUIRED = ['JWKS_URL', 'JWT_ISSUER', 'JWT_AUDIENCE', 'USER_SERVICE_URL', 'CLAIMS_SERVICE_URL', 'CORS_ORIGIN'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

const {JWKS_URL, JWT_ISSUER, JWT_AUDIENCE, USER_SERVICE_URL, CLAIMS_SERVICE_URL, CORS_ORIGIN, PORT = 3000} = process.env;

const app = createApp({
  // jose caches the key set and refetches it when a token names a key id it has not seen.
  getKey: createRemoteJWKSet(new URL(JWKS_URL), {timeoutDuration: 5000}),
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
  userServiceUrl: USER_SERVICE_URL,
  claimsServiceUrl: CLAIMS_SERVICE_URL,
  corsOrigin: CORS_ORIGIN,
});

app.listen(PORT, () => {
  console.log(`Gateway running on port ${PORT}`);
});
