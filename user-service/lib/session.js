export const SESSION_COOKIE = 'access_token';

export const sessionCookieOptions = (maxAgeSeconds) => ({
  httpOnly: true,
  sameSite: 'strict',
  path: '/',
  secure: process.env.COOKIE_SECURE !== 'false',
  ...(maxAgeSeconds ? {maxAge: maxAgeSeconds * 1000} : {}),
});
