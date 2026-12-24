export const ClaimStatus = {
  Pending: 'Pending',
  InReview: 'In review',
  Approved: 'Approved',
  Rejected: 'Rejected',
};

export const ClaimType = {
  Auto: 'Auto',
  Home: 'Home',
  Health: 'Health',
};

export const riskLevels = {Low: 'Low', Medium: 'Medium', High: 'High'};

export const suggestedActions = {FastTrack: 'Fast-track', StandardReview: 'Standard Review', FlagForInvestigation: 'Flag for Investigation'};

// The roles user-service puts in tokens. Customers are claimants; staff are adjusters.
export const Roles = {Claimant: 'claimant', Adjuster: 'adjuster'};
