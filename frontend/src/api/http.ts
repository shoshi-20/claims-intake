import axios, {isAxiosError} from 'axios';
import {API_URL} from '../config';

// The one axios instance every API call goes through, pointed at the gateway.
export const http = axios.create({
  baseURL: API_URL,
  headers: {'Content-Type': 'application/json'},
});

// True when the server answered 401: the request was refused because of the token.
export const isUnauthorizedError = (error: unknown): boolean => isAxiosError(error) && error.response?.status === 401;

let onUnauthorized: () => void = () => {};

// App registers what to do when the session ends: clear the token and go to the login page.
export const registerUnauthorizedHandler = (handler: () => void): void => {
  onUnauthorized = handler;
};

// A 401 on a request that carried a token means the token expired or was rejected. A 401 on a
// login attempt (no token) is just a wrong password, which the login form shows itself.
http.interceptors.response.use(undefined, (error) => {
  if (isUnauthorizedError(error) && error.config?.headers?.Authorization) {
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
