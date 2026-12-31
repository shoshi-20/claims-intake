import {getSigningKeys} from './keys.js';

// Public key set for verifiers (gateway, claims-service). Never includes private members.
export const getJwks = async () => {
  const {publicJwk} = await getSigningKeys();
  return {keys: [publicJwk]};
};
