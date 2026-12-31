import {ClaimStatus} from './types';

// The same workflow table as claims-service (services/claimStatus.js). The frontend uses it only
// to offer the allowed choices; the service enforces it.
const NEXT_STATUSES = new Map<string, ClaimStatus[]>([
  [ClaimStatus.PENDING, [ClaimStatus.IN_REVIEW]],
  [ClaimStatus.IN_REVIEW, [ClaimStatus.APPROVED, ClaimStatus.REJECTED]],
  [ClaimStatus.APPROVED, []],
  [ClaimStatus.REJECTED, []],
]);

export const allowedNextStatuses = (status: string): string[] => [...(NEXT_STATUSES.get(status) ?? [])];

export const isFinalStatus = (status: string): boolean => allowedNextStatuses(status).length === 0;

const ACTION_LABELS = new Map<string, string>([
  [ClaimStatus.IN_REVIEW, 'Start review'],
  [ClaimStatus.APPROVED, 'Approve'],
  [ClaimStatus.REJECTED, 'Reject'],
]);

export const statusActionLabel = (status: string): string => ACTION_LABELS.get(status) ?? status;
