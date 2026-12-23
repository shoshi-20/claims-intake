import { Router } from 'express';
import { register, login, staffLogin } from '../controllers/auth.controller.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/staff/login', staffLogin);

export default router;
