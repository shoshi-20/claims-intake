import { Router } from 'express';
import { register, login, staffLogin, me, logout } from '../controllers/auth.controller.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/staff/login', staffLogin);
router.get('/me', me);
router.post('/logout', logout);

export default router;
