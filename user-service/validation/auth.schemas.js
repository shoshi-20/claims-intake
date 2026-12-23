import {z} from 'zod';

// Trimmed and lower-cased before the format check, so "A@x.com " and "a@x.com" are one account.
const email = z
  .string({error: 'Email is required'})
  .trim()
  .toLowerCase()
  .pipe(z.email({error: 'Invalid email address'}));

// Unknown keys such as `role` are stripped: registration can never choose a role.
export const registerSchema = z.object({
  email,
  password: z.string({error: 'Password is required'}).min(8, {error: 'Password must be at least 8 characters'}),
});

// Login does not apply the length rule: a short password simply fails to match.
export const loginSchema = z.object({
  email,
  password: z.string({error: 'Password is required'}).min(1, {error: 'Password is required'}),
});

export const firstIssueMessage = (error) => error.issues[0]?.message ?? 'Invalid request';
