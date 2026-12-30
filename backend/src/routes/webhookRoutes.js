import { Router } from 'express';
import { handleWebhook } from '../controllers/webhookController.js';

const router = Router();

// Webhook endpoints for external supplier & carrier callbacks
router.post('/supplier', handleWebhook);
router.post('/delivery', handleWebhook);
router.post('/events', handleWebhook);

export default router;
