import {ClaimStatus} from '../types';

// The same workflow table as claims-service (services/claimStatus.js). The frontend uses it only
// to offer the allowed choices; the service enforces it.
const NEXT_STATUSES = new Map<string, ClaimStatus[]>([
  [ClaimStatus.PENDING, [ClaimStatus.IN_REVIEW]],
  [ClaimStatus.IN_REVIEW, [ClaimStatus.APPROVED, ClaimStatus.REJECTED]],
  [ClaimStatus.APPROVED, []],
  [ClaimStatus.REJECTED, []],
]);

export const allowedNextStatuses = (status: string): string[] => [...(NEXT_STATUSES.get(status) ?? [])];
