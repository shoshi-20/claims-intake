import {calculateJwkThumbprint, exportJWK, importPKCS8} from 'jose';

export const ALGORITHM = 'RS256';

let signingKeys;

// The PEM may arrive with real newlines or with literal "\n" sequences
// (one-line .env values), so both forms are accepted.
const readPrivateKeyPem = () => {
  const value = process.env.JWT_PRIVATE_KEY;
  if (!value) throw new Error('JWT_PRIVATE_KEY is not set');
  return value.replace(/\\n/g, '\n');
};

const loadSigningKeys = async () => {
  const privateKey = await importPKCS8(readPrivateKeyPem(), ALGORITHM, {extractable: true});
  // Keep only the public members of the RSA key: modulus and exponent.
  const {kty, n, e} = await exportJWK(privateKey);
  const kid = await calculateJwkThumbprint({kty, n, e});
  return {
    privateKey,
    kid,
    publicJwk: {kty, n, e, kid, alg: ALGORITHM, use: 'sig'},
  };
};

// Loaded once, on first use, so importing this module never needs the key.
export const getSigningKeys = () => {
  signingKeys ??= loadSigningKeys();
  return signingKeys;
};
