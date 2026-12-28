import {describe, it, expect} from 'vitest';
import {getUserFromToken, loginPathFor} from '../../../src/features/auth/token';

// Builds a token-shaped string. Only the payload matters: the browser never verifies the
// signature (the gateway and services do), it only reads who is signed in.
const tokenWith = (payload: object) => {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64url = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `eyJhbGciOiJSUzI1NiJ9.${base64url}.signature`;
};

describe('getUserFromToken', () => {
  it('getUserFromToken reads id, email and role from the payload and returns null for garbage', () => {
    expect(getUserFromToken(tokenWith({sub: 'u1', id: 'u1', email: 'a@x.com', role: 'claimant'}))).toEqual({
      id: 'u1',
      email: 'a@x.com',
      role: 'claimant',
    });
    expect(getUserFromToken(tokenWith({sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'}))).toEqual({
      id: 'emp-1',
      email: 'adj@x.com',
      role: 'adjuster',
    });
    expect(getUserFromToken('garbage')).toBeNull();
    expect(getUserFromToken('a.%%%.c')).toBeNull();
    expect(getUserFromToken('')).toBeNull();
  });

  it.each([
    ['an unknown role', {sub: 'u1', email: 'a@x.com', role: 'admin'}],
    ['no role', {sub: 'u1', email: 'a@x.com'}],
    ['no user id', {email: 'a@x.com', role: 'claimant'}],
    ['a non-string email', {sub: 'u1', email: 42, role: 'claimant'}],
  ])('returns null for a payload with %s', (_label, payload) => {
    expect(getUserFromToken(tokenWith(payload))).toBeNull();
  });

  it('decodes non-ASCII characters in the payload', () => {
    expect(getUserFromToken(tokenWith({sub: 'u1', email: 'dana@exämple.com', role: 'claimant'}))?.email).toBe('dana@exämple.com');
  });
});

describe('loginPathFor', () => {
  it('loginPathFor("adjuster") is "/staff/login"; "claimant" and null give "/login"', () => {
    expect(loginPathFor('adjuster')).toBe('/staff/login');
    expect(loginPathFor('claimant')).toBe('/login');
    expect(loginPathFor(null)).toBe('/login');
  });
});
