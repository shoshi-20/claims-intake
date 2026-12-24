import {createContext} from 'react';
import type {TokenUser} from './auth/token';

// Who is signed in, read from the token: id, email and role ('claimant' or 'adjuster').
export type AuthUser = TokenUser;

export interface AuthContextType {
  token: string;
  currentUser: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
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
