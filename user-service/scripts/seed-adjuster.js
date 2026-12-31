// Creates an employee account with the adjuster role. Employees cannot self-register;
// this script is the only way to create one.
// Usage: npm run seed:adjuster -- <email> <password>
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hashPassword} from '../lib/passwords.js';
import {registerSchema} from '../validation/auth.schemas.js';

export const createAdjuster = async (pool, {email, password}) => {
  // Same rules as customer registration: valid email (stored lower-cased), 8+ character password.
  const account = registerSchema.parse({email, password});
  const hash = await hashPassword(account.password);
  const result = await pool.query(
    "INSERT INTO employees (email, password_hash, role) VALUES ($1, $2, 'adjuster') RETURNING id, email",
    [account.email, hash],
  );
  return result.rows[0];
};

const runCli = async ([email, password]) => {
  if (!email || !password) {
    console.error('Usage: npm run seed:adjuster -- <email> <password>');
    process.exitCode = 1;
    return;
  }

  // Imported here so that importing createAdjuster (e.g. in tests) never opens a database pool.
  const {default: pool} = await import('../db/pool.js');
  try {
    const adjuster = await createAdjuster(pool, {email, password});
    console.log(`Created adjuster ${adjuster.email} (${adjuster.id})`);
  } catch (err) {
    if (err.code === '23505') console.error('An employee with this email already exists');
    else if (err.issues) console.error(err.issues[0].message);
    else console.error('Failed to create adjuster:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli(process.argv.slice(2));
}
