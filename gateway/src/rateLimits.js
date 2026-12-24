import {rateLimit} from 'express-rate-limit';

const MINUTE = 60 * 1000;

// Limits per window. Login and staff login share one counter, so switching between the two
// login forms does not double an attacker's guesses.
const DEFAULTS = {
  login: {windowMs: 15 * MINUTE, limit: 10}, // per IP: guessing passwords
  register: {windowMs: 60 * MINUTE, limit: 5}, // per IP: mass account creation
  checkDescription: {windowMs: MINUTE, limit: 30}, // per user: each call costs an OpenAI request
  claims: {windowMs: MINUTE, limit: 100}, // per user: every other /claims route
};

// Runs only after authentication, so req.user is always set.
const byUser = (req) => req.user.id;

// One limiter per rule, each with its own in-memory counters. `overrides` changes limits or
// windows per rule, e.g. {login: {limit: 2}} in tests.
export const buildLimiters = (overrides = {}) => {
  const limiter = (name, keyGenerator) =>
    rateLimit({
      ...DEFAULTS[name],
      ...overrides[name],
      ...(keyGenerator ? {keyGenerator} : {}), // without one, the key is the client IP
      standardHeaders: true, // RateLimit-* headers tell clients how much is left
      legacyHeaders: false,
      message: {error: 'Too many requests, please try again later'},
    });

  return {
    login: limiter('login'),
    register: limiter('register'),
    checkDescription: limiter('checkDescription', byUser),
    claims: limiter('claims', byUser),
  };
};
