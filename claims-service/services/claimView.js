import {Roles} from '../enums.js';

// An allowlist, so a new internal field stays hidden from customers by default.
const CUSTOMER_FIELDS = [
  '_id',
  'userId',
  'claimantName',
  'policyNumber',
  'claimType',
  'incidentDate',
  'description',
  'documentKey',
  'status',
  'createdAt',
];

// The claim as this caller may see it: adjusters get all of it, anyone else the customer fields.
export const claimViewFor = (user, claim) =>
  user.role === Roles.Adjuster ? claim : Object.fromEntries(CUSTOMER_FIELDS.map((field) => [field, claim[field]]));
