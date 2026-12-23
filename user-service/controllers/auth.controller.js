import bcrypt from 'bcrypt';
import pool from '../db/pool.js';
import {signToken} from '../lib/tokens.js';
import {firstIssueMessage, loginSchema, registerSchema} from '../validation/auth.schemas.js';

const BCRYPT_COST = 10;
const INVALID_CREDENTIALS = 'Invalid email or password';

// A real bcrypt hash (cost 10) of a throwaway value. Comparing against it when the
// account does not exist makes "unknown email" take as long as "wrong password".
const DUMMY_HASH = '$2b$10$cnfCiRBWMPun.B4NhVaCjOM21G9.b1BeAC0fh.e9vYX6s2FxQe9vq';

const serverError = (res, err) => {
  console.error(err);
  res.status(500).json({error: 'Server error'});
};

const register = async (req, res) => {
  const parsed = registerSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  try {
    const {email, password} = parsed.data;
    const hash = await bcrypt.hash(password, BCRYPT_COST);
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

const login = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  try {
    const {email, password} = parsed.data;
    const result = await pool.query('SELECT id, email, password_hash FROM customers WHERE email = $1', [email]);
    const customer = result.rows[0];

    const isMatch = await bcrypt.compare(password, customer?.password_hash ?? DUMMY_HASH);
    if (!customer || !isMatch) return res.status(401).json({error: INVALID_CREDENTIALS});

    const token = await signToken({sub: customer.id, email: customer.email, role: 'claimant'}, '1d');
    res.json({token});
  } catch (err) {
    serverError(res, err);
  }
};

export {register, login};
