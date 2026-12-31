import bcrypt from 'bcrypt';

const BCRYPT_COST = 10;

// bcrypt only uses the first 72 bytes of a password and silently ignores the rest, so a longer
// password would match any other password with the same first 72 bytes. The limit is in UTF-8
// bytes, not characters: a Hebrew letter takes 2 bytes, many emoji take 4.
export const MAX_PASSWORD_BYTES = 72;
export const fitsBcrypt = (password) => Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;

// A real bcrypt hash (cost 10) of a throwaway value. Comparing against it when there is no
// usable account makes "unknown email" take as long as "wrong password".
const DUMMY_HASH = '$2b$10$cnfCiRBWMPun.B4NhVaCjOM21G9.b1BeAC0fh.e9vYX6s2FxQe9vq';

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

// Always runs exactly one bcrypt comparison, so timing does not reveal whether the account exists.
// A password over the byte limit can never be correct, because no stored password is that long.
export const passwordMatches = async (password, account) => {
  const candidate = fitsBcrypt(password) ? account : undefined;
  const isMatch = await bcrypt.compare(password, candidate?.password_hash ?? DUMMY_HASH);
  return Boolean(candidate) && isMatch;
};
