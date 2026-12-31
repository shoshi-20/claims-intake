import {http, isUnauthorizedError} from '../../shared/api/http';
import type {User} from './types';

const signIn = async (url: string, email: string, password: string): Promise<User> => {
  const {data} = await http.post(url, {email, password});
  if (!data?.role) throw new Error('Unexpected login response from server');
  return data;
};

export const login = (email: string, password: string) => signIn('/auth/login', email, password);

export const staffLogin = (email: string, password: string) => signIn('/auth/staff/login', email, password);

export const register = async (email: string, password: string) => {
  const response = await http.post('/auth/register', {email, password});
  return response.data;
};

// null means signed out.
export const getMe = async (): Promise<User | null> => {
  try {
    const {data} = await http.get<User>('/auth/me');
    return data;
  } catch (error) {
    if (isUnauthorizedError(error)) return null;
    throw error;
  }
};

export const logout = async (): Promise<void> => {
  await http.post('/auth/logout');
};
