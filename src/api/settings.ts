import { Router } from 'express';
import { config } from '../config.js';
import { sendTestEmail } from '../alerts/email.js';
import { ApiError } from './middleware/error-handler.js';

export function createSettingsRouter(): Router {
  const router = Router();

  // Get current settings (smtp config without password)
  router.get('/', (_req, res) => {
    res.json({
      smtp: {
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.secure,
        user: config.smtp.user,
        from: config.smtp.from,
        configured: !!(config.smtp.user && config.smtp.pass),
      },
      queue: {
        concurrency: config.queue.concurrency,
        maxRetries: config.queue.maxRetries,
        retryDelay: config.queue.retryDelay,
      },
      storage: {
        maxRetainedRuns: config.storage.maxRetainedRuns,
      },
    });
  });

  // Send test email
  router.post('/test-email', async (req, res, next) => {
    try {
      const { to } = req.body;
      if (!to) throw new ApiError(400, '"to" email address is required');

      await sendTestEmail(to);
      res.json({ success: true, message: `Test email sent to ${to}` });
    } catch (err) { next(err); }
  });

  return router;
}
