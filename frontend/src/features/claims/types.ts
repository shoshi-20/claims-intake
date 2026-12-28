export enum ClaimStatus {
  PENDING = 'Pending',
  IN_REVIEW = 'In review',
  APPROVED = 'Approved',
  REJECTED = 'Rejected',
}

export enum ClaimType {
  AUTO = 'Auto',
  HOME = 'Home',
  HEALTH = 'Health',
}

export type AIRiskLevel = 'Low' | 'Medium' | 'High';

export type AISuggestedAction = 'Fast-track' | 'Standard Review' | 'Flag for Investigation';

export interface AIAssessment {
  riskLevel: AIRiskLevel;
  riskFactors: string[];
  completenessScore: number;
  suggestedAction: AISuggestedAction;
  summary: string;
  analyzedAt: string;
}

export interface DescriptionHints {
  completeness: number;
  missing: string[];
  suggestions: string[];
  isReadyToSubmit: boolean;
}

export interface Claim {
  _id: string;
  userId: string;
  claimantName: string;
  policyNumber: string;
  claimType: ClaimType;
  incidentDate: string;
  description: string;
  documentKey?: string;
  aiAssessment?: AIAssessment;
  status: ClaimStatus;
}

export interface ClaimPage {
  items: Claim[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ClaimStats {
  total: number;
  approved: number;
  pending: number;
}
