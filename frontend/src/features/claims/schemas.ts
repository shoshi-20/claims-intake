import {z} from 'zod';
import {ClaimType} from './types';

// The same limits and messages as claims-service.
const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, {error: `${label} is required`})
    .max(max, {error: `${label} is too long (at most ${max} characters)`});

export const claimSchema = z.object({
  claimantName: requiredText('Claimant name', 200),
  policyNumber: requiredText('Policy number', 100),
  claimType: z.enum(ClaimType),
  incidentDate: z.string().min(1, {error: 'Incident date is required'}),
  description: requiredText('Description', 5000),
});

export type NewClaimValues = z.infer<typeof claimSchema>;
export type NewClaimRequest = NewClaimValues & {documentKey?: string};
