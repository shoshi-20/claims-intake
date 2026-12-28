export type Role = 'claimant' | 'adjuster';

export interface TokenUser {
  id: string;
  email: string;
  role: Role;
}

const ROLES: readonly string[] = ['claimant', 'adjuster'];

// JWT parts are base64url; atob needs plain base64 with padding. Decoding the bytes as UTF-8
// keeps non-ASCII characters intact.
const decodeBase64Url = (part: string) => {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

// Reads who is signed in from the token's payload. The browser does not verify the signature:
// the gateway and the services do that on every request. A token that does not name a user
// with a known role is treated as no session at all.
export const getUserFromToken = (token: string): TokenUser | null => {
  try {
    const [, payloadPart] = token.split('.');
    if (!payloadPart) return null;

    const payload = JSON.parse(decodeBase64Url(payloadPart)) as Record<string, unknown>;
    const {sub, email, role} = payload;
    if (typeof sub !== 'string' || !sub || typeof email !== 'string' || typeof role !== 'string' || !ROLES.includes(role)) {
      return null;
    }
    return {id: sub, email, role: role as Role};
  } catch {
    return null;
  }
};

// Where a signed-out user belongs: an adjuster back to the staff sign-in, anyone else to the
// customer one. Used by sign-out and when a session expires.
export const loginPathFor = (role: Role | null): string => (role === 'adjuster' ? '/staff/login' : '/login');
