import {createContext} from 'react';
import type {TokenUser} from './auth/token';

// Who is signed in, read from the token: id, email and role ('claimant' or 'adjuster').
export type AuthUser = TokenUser;

// Customers and staff sign in through separate endpoints.
export type LoginKind = 'customer' | 'staff';

export interface AuthContextType {
  token: string;
  currentUser: AuthUser | null;
  login: (email: string, password: string, kind?: LoginKind) => Promise<void>;
  // Clears the session and goes to the sign-in page for the user's role.
  logout: () => void;
  setToken: (token: string) => void;
}

export const AuthContext = createContext<AuthContextType>({
  token: '',
  currentUser: null,
  login: async () => {},
  logout: () => {},
  setToken: () => {},
});
