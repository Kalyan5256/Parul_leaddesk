import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { startBreak, endBreak, getBreakStatus } from '../controllers/breakController.js';

const router = Router();

// All authenticated roles may use break endpoints.
router.get('/status', authenticate, getBreakStatus);
router.post('/start', authenticate, startBreak);
router.post('/end', authenticate, endBreak);

export default router;
