import {ClaimStatus} from '../enums.js';

// The claim workflow. Approved and Rejected are final. The frontend keeps a copy of this table
// to show only the allowed choices, but this service is the one that enforces it.
// A Map, not an object literal, so a status such as "constructor" finds nothing.
const NEXT_STATUSES = new Map([
  [ClaimStatus.Pending, [ClaimStatus.InReview]],
  [ClaimStatus.InReview, [ClaimStatus.Approved, ClaimStatus.Rejected]],
  [ClaimStatus.Approved, []],
  [ClaimStatus.Rejected, []],
]);

// Returns a copy, so a caller can never change the table.
export const allowedNextStatuses = (status) => [...(NEXT_STATUSES.get(status) ?? [])];

export const isLegalTransition = (from, to) => allowedNextStatuses(from).includes(to);
