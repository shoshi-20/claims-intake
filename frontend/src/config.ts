// The gateway is the frontend's only backend. VITE_API_URL is read at build time; docker compose
// sets it, and without it the app uses the gateway's local address.
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
