import {z} from 'zod';

// The same rules and messages as user-service.
const email = z
  .string()
  .trim()
  .max(254, {error: 'Email is too long'})
  .pipe(z.email({error: 'Invalid email address'}));

export const loginSchema = z.object({email, password: z.string().min(1, {error: 'Password is required'})});

export const registerSchema = z.object({
  email,
  password: z
    .string()
    .min(8, {error: 'Password must be at least 8 characters'})
    .refine((value) => new TextEncoder().encode(value).length <= 72, {error: 'Password is too long (at most 72 bytes)'}),
});

export type Credentials = z.infer<typeof loginSchema>;
