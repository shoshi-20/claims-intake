import {SignJWT} from 'jose';
import {ALGORITHM, getSigningKeys} from './keys.js';

// `id` repeats `sub` so clients that read `id` from the payload keep working.
export const signToken = async ({sub, email, role}, expiresIn) => {
  const {privateKey, kid} = await getSigningKeys();
  return new SignJWT({id: sub, email, role})
    .setProtectedHeader({alg: ALGORITHM, kid, typ: 'JWT'})
    .setSubject(sub)
    .setIssuer(process.env.JWT_ISSUER)
    .setAudience(process.env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
};
