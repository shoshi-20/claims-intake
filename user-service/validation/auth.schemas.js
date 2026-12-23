import {z} from 'zod';

// bcrypt only uses the first 72 bytes of a password and silently ignores the rest, so a longer
// password would match any other password with the same first 72 bytes. The limit is in UTF-8
// bytes, not characters: a Hebrew letter takes 2 bytes, many emoji take 4.
const MAX_PASSWORD_BYTES = 72;
const fitsBcrypt = (value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES;
const TOO_LONG = `Password is too long (at most ${MAX_PASSWORD_BYTES} bytes)`;

// Trimmed and lower-cased before the format check, so "A@x.com " and "a@x.com" are one account.
const email = z
  .string({error: 'Email is required'})
  .trim()
  .toLowerCase()
  .pipe(z.email({error: 'Invalid email address'}));

// Unknown keys such as `role` are stripped: registration can never choose a role.
export const registerSchema = z.object({
  email,
  password: z
    .string({error: 'Password is required'})
    .min(8, {error: 'Password must be at least 8 characters'})
    .refine(fitsBcrypt, {error: TOO_LONG}),
});

// Login does not apply the 8-character rule: a short password simply fails to match.
// It does apply the byte limit, so a long password cannot match on its first 72 bytes.
export const loginSchema = z.object({
  email,
  password: z
    .string({error: 'Password is required'})
    .min(1, {error: 'Password is required'})
    .refine(fitsBcrypt, {error: TOO_LONG}),
});

export const firstIssueMessage = (error) => error.issues[0]?.message ?? 'Invalid request';
