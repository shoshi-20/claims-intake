import {http} from '../../shared/api/http';

export const login = async (email: string, password: string) => {
  const response = await http.post('/auth/login', {email, password});
  if (!response.data?.token) throw new Error('Unexpected login response from server');
  return response.data;
};

// Employees sign in here; customer and staff accounts are separate.
export const staffLogin = async (email: string, password: string) => {
  const response = await http.post('/auth/staff/login', {email, password});
  if (!response.data?.token) throw new Error('Unexpected login response from server');
  return response.data;
};

export const register = async (email: string, password: string) => {
  const response = await http.post('/auth/register', {email, password});
  return response.data;
};
