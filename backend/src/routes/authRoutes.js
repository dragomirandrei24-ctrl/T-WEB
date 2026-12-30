import { Router } from 'express';
import { register, login, getCurrentUser } from '../controllers/authController.js';
import { authenticate } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';

const router = Router();

router.post('/register', validateBody(['email', 'password', 'fullName']), register);
router.post('/login', validateBody(['email', 'password']), login);
router.get('/me', authenticate, getCurrentUser);

export default router;
