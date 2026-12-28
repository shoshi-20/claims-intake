import axios, {isAxiosError} from 'axios';
import {API_URL} from '../config';

// The one axios instance every API call goes through, pointed at the gateway.
export const http = axios.create({
  baseURL: API_URL,
  headers: {'Content-Type': 'application/json'},
  withCredentials: true,
});

// True when the server answered 401: the request was refused because of the session.
export const isUnauthorizedError = (error: unknown): boolean => isAxiosError(error) && error.response?.status === 401;

let onUnauthorized: () => void = () => {};

// A 401 from these is an answer, not an ended session.
const OWN_401 = new Set(['/auth/login', '/auth/staff/login', '/auth/me']);
export const registerUnauthorizedHandler = (handler: () => void): void => {
  onUnauthorized = handler;
};

http.interceptors.response.use(undefined, (error) => {
  if (isUnauthorizedError(error) && !OWN_401.has(error.config?.url ?? '')) {
    onUnauthorized();
  }
  return Promise.reject(error);
});

// The services answer errors as {error: "message"}; show that message when there is one.
export const getErrorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const message = (error.response?.data as {error?: unknown} | undefined)?.error;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};
