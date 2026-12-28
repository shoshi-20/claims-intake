import {describe, it, expect, vi, afterEach} from 'vitest';
import {AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig} from 'axios';
import {getErrorMessage, http, isUnauthorizedError, registerUnauthorizedHandler} from '../../../src/shared/api/http';

const axiosErrorWith = (status: number, data: unknown) => {
  const config = {headers: {}} as InternalAxiosRequestConfig;
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, {status, statusText: '', headers: {}, config, data});
};

// Answers every request with the given status, as the server would, without any network.
const answerWith =
  (status: number): AxiosAdapter =>
  async (config) => {
    throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, {status, statusText: '', headers: {}, config, data: {error: 'x'}});
  };

afterEach(() => {
  registerUnauthorizedHandler(() => {});
});

describe('getErrorMessage', () => {
  it('getErrorMessage returns response.data.error for an axios error and the fallback otherwise', () => {
    expect(getErrorMessage(axiosErrorWith(401, {error: 'Invalid email or password'}), 'Login failed')).toBe('Invalid email or password');
    expect(getErrorMessage(axiosErrorWith(500, '<html>oops</html>'), 'Login failed')).toBe('Login failed');
    expect(getErrorMessage(axiosErrorWith(400, {error: ''}), 'Login failed')).toBe('Login failed');
    expect(getErrorMessage(new AxiosError('Network Error', 'ERR_NETWORK'), 'Login failed')).toBe('Login failed');
    expect(getErrorMessage(new Error('boom'), 'Login failed')).toBe('Login failed');
    expect(getErrorMessage('not an error', 'Login failed')).toBe('Login failed');
  });
});

describe('the 401 handler', () => {
  it('runs when a request that carried a token gets 401 (the session has ended)', async () => {
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    await expect(http.get('/claims', {headers: {Authorization: 'Bearer old-token'}, adapter: answerWith(401)})).rejects.toThrow();

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not run for a failed login, which has no token and must show its own error', async () => {
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    await expect(http.post('/auth/login', {}, {adapter: answerWith(401)})).rejects.toThrow();

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not run for other errors', async () => {
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    await expect(http.get('/claims', {headers: {Authorization: 'Bearer t'}, adapter: answerWith(403)})).rejects.toThrow();

    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe('isUnauthorizedError', () => {
  it('is true only for a 401 from the server', () => {
    expect(isUnauthorizedError(axiosErrorWith(401, {error: 'Invalid token'}))).toBe(true);
    expect(isUnauthorizedError(axiosErrorWith(403, {error: 'Forbidden'}))).toBe(false);
    expect(isUnauthorizedError(new Error('401'))).toBe(false);
  });
});
