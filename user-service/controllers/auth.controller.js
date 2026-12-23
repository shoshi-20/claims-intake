import pool from '../db/pool.js';
import {hashPassword, passwordMatches} from '../lib/passwords.js';
import {signToken} from '../lib/tokens.js';
import {firstIssueMessage, loginSchema, registerSchema} from '../validation/auth.schemas.js';

const INVALID_CREDENTIALS = 'Invalid email or password';

const serverError = (res, err) => {
  console.error(err);
  res.status(500).json({error: 'Server error'});
};

// Customers only: registration never creates an employee and never reads a role.
const register = async (req, res) => {
  const parsed = registerSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  try {
    const {email, password} = parsed.data;
    const hash = await hashPassword(password);
    const result = await pool.query(
      'INSERT INTO customers (email, password_hash) VALUES ($1, $2) RETURNING id, email',
      [email, hash],
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({error: 'Email already exists'});
    serverError(res, err);
  }
};

// Customer login: looks only in `customers`, issues a 1 day claimant token.
const login = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  try {
    const {email, password} = parsed.data;
    const result = await pool.query('SELECT id, email, password_hash FROM customers WHERE email = $1', [email]);
    const customer = result.rows[0];
    if (!(await passwordMatches(password, customer))) return res.status(401).json({error: INVALID_CREDENTIALS});

    const token = await signToken({sub: customer.id, email: customer.email, role: 'claimant'}, '1d');
    res.json({token});
  } catch (err) {
    serverError(res, err);
  }
};

// Staff login: looks only in `employees`, rejects inactive accounts, issues a 4 hour token.
const staffLogin = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  try {
    const {email, password} = parsed.data;
    const result = await pool.query(
      'SELECT id, email, password_hash, role, active FROM employees WHERE email = $1',
      [email],
    );
    // An inactive employee is treated exactly like a missing one: same error, same timing.
    const employee = result.rows[0]?.active ? result.rows[0] : undefined;
    if (!(await passwordMatches(password, employee))) return res.status(401).json({error: INVALID_CREDENTIALS});

    const token = await signToken({sub: employee.id, email: employee.email, role: employee.role}, '4h');
    res.json({token});
  } catch (err) {
    serverError(res, err);
  }
};

export {register, login, staffLogin};
