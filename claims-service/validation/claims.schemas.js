import {z} from 'zod';
import {ClaimStatus, ClaimType, riskLevels} from '../enums.js';
import {ALLOWED_FILE_TYPE_NAMES, isAllowedContentType} from '../services/storage.service.js';

export const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_NAME_LENGTH = 200;
const MAX_POLICY_NUMBER_LENGTH = 100;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
// Bounds the skip a request can ask for.
const MAX_PAGE = 10_000;

const oneOf = (values) => values.join(', ');

// A string that must contain something other than whitespace once trimmed.
const requiredText = (label, max) =>
  z
    .string({error: `${label} is required`})
    .trim()
    .min(1, {error: `${label} is required`})
    .max(max, {error: `${label} is too long (at most ${max} characters)`});

// The pieces below are exported so check-description validates the same way as createClaim.
export const description = requiredText('Description', MAX_DESCRIPTION_LENGTH);

export const claimType = z.enum(Object.values(ClaimType), {
  error: `Claim type must be one of: ${oneOf(Object.values(ClaimType))}`,
});

// A calendar date ("2026-12-20") or a full ISO timestamp, which is what the frontend sends.
// Impossible dates such as 2026-02-30 and non-strings are rejected.
export const incidentDate = z
  .union([z.iso.date(), z.iso.datetime({offset: true})], {error: 'Incident date must be a valid ISO date'})
  .transform((value) => new Date(value));

// Unknown keys (userId, status, aiAssessment, ...) are stripped: the server sets those.
export const createClaimSchema = z.object(
  {
    claimantName: requiredText('Claimant name', MAX_NAME_LENGTH),
    policyNumber: requiredText('Policy number', MAX_POLICY_NUMBER_LENGTH),
    claimType,
    incidentDate,
    description,
    documentKey: z.string({error: 'documentKey must be a string'}).optional(),
  },
  {error: 'Request body must be a JSON object'},
);

// The live hints while the customer types: the same rules as createClaim, so nothing reaches
// the AI that createClaim would reject. The date is optional, as it was before.
export const checkDescriptionSchema = z.object(
  {
    description,
    claimType,
    incidentDate: incidentDate.optional(),
  },
  {error: 'Request body must be a JSON object'},
);

// Query strings arrive as text, so numbers are converted before the range check.
const queryInt = (name, max, fallback) =>
  z.coerce
    .number({error: `${name} must be a number`})
    .int({error: `${name} must be a whole number`})
    .min(1, {error: `${name} must be between 1 and ${max}`})
    .max(max, {error: `${name} must be between 1 and ${max}`})
    .default(fallback);

export const listQuerySchema = z.object({
  status: z.enum(Object.values(ClaimStatus), {error: `status must be one of: ${oneOf(Object.values(ClaimStatus))}`}).optional(),
  riskLevel: z.enum(Object.values(riskLevels), {error: `riskLevel must be one of: ${oneOf(Object.values(riskLevels))}`}).optional(),
  page: queryInt('page', MAX_PAGE, 1),
  pageSize: queryInt('pageSize', MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE),
});

export const updateStatusSchema = z.object(
  {
    status: z.enum(Object.values(ClaimStatus), {error: `status must be one of: ${oneOf(Object.values(ClaimStatus))}`}),
  },
  {error: 'Request body must be a JSON object'},
);

// The file name only has to be present: storage.service turns any name into a safe key.
// An empty fileType counts as missing; the refine runs only on a non-empty one, so each case
// gets its own message. The allowed names come from storage.service's table.
export const uploadUrlSchema = z.object(
  {
    fileName: requiredText('File name', 255),
    fileType: z
      .string({error: 'File type is required'})
      .min(1, {error: 'File type is required', abort: true})
      .refine(isAllowedContentType, {error: `File type must be one of: ${oneOf(ALLOWED_FILE_TYPE_NAMES)}`}),
  },
  {error: 'Request body must be a JSON object'},
);

// Upload keys are claims/{userId}/{uuid}-{safeName}. A claim may only point at a file under its
// own user's prefix, and the rest must be one plain file name: no slashes, so no "../" and no
// sub-folders, and it starts with a letter or digit, so it is never "." or "..".
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const isOwnDocumentKey = (key, userId) => {
  const prefix = `claims/${userId}/`;
  return key.startsWith(prefix) && SAFE_FILE_NAME.test(key.slice(prefix.length));
};

// MongoDB ids are 24 hex characters. Anything else cannot name a claim, so the caller answers
// 404 instead of letting Mongoose throw a CastError (which would become a 500).
export const isValidObjectId = (id) => /^[0-9a-fA-F]{24}$/.test(id);

export const firstIssueMessage = (error) => error.issues[0]?.message ?? 'Invalid request';
