import {http} from './http';

export const login = async (email: string, password: string) => {
  const response = await http.post('/auth/login', {email, password});
  if (!response.data?.token) throw new Error('Unexpected login response from server');
  return response.data;
};

export const register = async (email: string, password: string) => {
  const response = await http.post('/auth/register', {email, password});
  return response.data;
};
