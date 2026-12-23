import bcrypt from 'bcrypt';

const BCRYPT_COST = 10;

// A real bcrypt hash (cost 10) of a throwaway value. Comparing against it when there is no
// usable account makes "unknown email" take as long as "wrong password".
const DUMMY_HASH = '$2b$10$cnfCiRBWMPun.B4NhVaCjOM21G9.b1BeAC0fh.e9vYX6s2FxQe9vq';

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

// Always runs exactly one bcrypt comparison, so timing does not reveal whether the account exists.
export const passwordMatches = async (password, account) => {
  const isMatch = await bcrypt.compare(password, account?.password_hash ?? DUMMY_HASH);
  return Boolean(account) && isMatch;
};
