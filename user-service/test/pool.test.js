import {it, expect, vi, afterEach} from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
});

it('creating the database pool never logs the connection string or its password', async () => {
  process.env.DATABASE_URL = 'postgres://claims:s3cret-pa55@db.internal:5432/claims';
  const logged = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    vi.spyOn(console, method).mockImplementation((...args) => logged.push(args.join(' ')));
  }

  const {default: pool} = await import('../db/pool.js');

  expect(pool.options.connectionString).toBe(process.env.DATABASE_URL);
  expect(logged.join('\n')).not.toContain('s3cret-pa55');
  await pool.end();
});
