// Generates the RSA key pair user-service signs tokens with.
// Usage (from the repo root): node scripts/generate-keys.mjs >> user-service/.env
// Prints one line, JWT_PRIVATE_KEY="...", with the PEM newlines escaped as \n.
// Verifiers never need this value: they fetch the public key from user-service's JWKS endpoint.
import {generateKeyPairSync} from 'node:crypto';

const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const pem = privateKey.export({type: 'pkcs8', format: 'pem'});
const escaped = pem.trim().replace(/\r?\n/g, '\\n');

console.log(`JWT_PRIVATE_KEY="${escaped}"`);
