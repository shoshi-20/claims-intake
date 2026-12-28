export type Role = 'claimant' | 'adjuster';

export interface User {
  id: string;
  email: string;
  role: Role;
}
