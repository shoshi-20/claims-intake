import {generateKeyPairSync} from 'node:crypto';
import {createLocalJWKSet, jwtVerify} from 'jose';
import {getJwks} from '../../lib/jwks.js';

export const TEST_ISSUER = 'claims-intake-test';
export const TEST_AUDIENCE = 'claims-intake-api-test';

// Gives user-service a throwaway signing key so tests never need a .env file.
export const useTestSigningKey = () => {
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  process.env.JWT_PRIVATE_KEY = privateKey.export({type: 'pkcs8', format: 'pem'});
  process.env.JWT_ISSUER = TEST_ISSUER;
  process.env.JWT_AUDIENCE = TEST_AUDIENCE;
};

export const verifyIssuedToken = async (token) => {
  const {payload} = await jwtVerify(token, createLocalJWKSet(await getJwks()), {
    algorithms: ['RS256'],
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
  });
  return payload;
};
