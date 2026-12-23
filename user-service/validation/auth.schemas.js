import {z} from 'zod';
import {fitsBcrypt, MAX_PASSWORD_BYTES} from '../lib/passwords.js';

// 254 characters is the longest address SMTP allows; it also fits the VARCHAR(255) column.
const MAX_EMAIL_LENGTH = 254;

// Trimmed and lower-cased before the format check, so "A@x.com " and "a@x.com" are one account.
const email = z
  .string({error: 'Email is required'})
  .trim()
  .toLowerCase()
  .max(MAX_EMAIL_LENGTH, {error: 'Email is too long'})
  .pipe(z.email({error: 'Invalid email address'}));

// Unknown keys such as `role` are stripped: registration can never choose a role.
// The byte limit protects new passwords from bcrypt's silent truncation (see lib/passwords.js).
export const registerSchema = z.object({
  email,
  password: z
    .string({error: 'Password is required'})
    .min(8, {error: 'Password must be at least 8 characters'})
    .refine(fitsBcrypt, {error: `Password is too long (at most ${MAX_PASSWORD_BYTES} bytes)`}),
});

// Login checks only that a password is present. A password that is too short or too long
// cannot be correct, so it fails like any wrong password: 401 "Invalid email or password".
export const loginSchema = z.object({
  email,
  password: z.string({error: 'Password is required'}).min(1, {error: 'Password is required'}),
});

export const firstIssueMessage = (error) => error.issues[0]?.message ?? 'Invalid request';
