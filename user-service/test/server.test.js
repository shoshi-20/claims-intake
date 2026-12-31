import {it, expect, vi} from 'vitest';
import request from 'supertest';

vi.mock('../db/pool.js', () => ({default: {query: vi.fn()}}));

const {default: app} = await import('../server.js');

it('sends no CORS headers: browsers reach it only through the gateway', async () => {
  const res = await request(app).get('/health').set('Origin', 'https://evil.example');

  expect(res.headers['access-control-allow-origin']).toBeUndefined();
});
