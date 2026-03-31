import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { emailSettings } from '../db/schema.js';
import { sendTestEmail } from '../alerts/email.js';
import { ApiError } from './middleware/error-handler.js';

const DEFAULT_ID = 'default';

async function getOrCreateEmailSettings() {
  let settings = await db.query.emailSettings.findFirst({
    where: eq(emailSettings.id, DEFAULT_ID),
  });
  if (!settings) {
    await db.insert(emailSettings).values({
      id: DEFAULT_ID,
      fromEmail: config.smtp.from,
      defaultRecipients: [],
      customMessage: '',
    });
    settings = await db.query.emailSettings.findFirst({
      where: eq(emailSettings.id, DEFAULT_ID),
    });
  }
  return settings!;
}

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

  // Get email notification settings
  router.get('/email', async (_req, res, next) => {
    try {
      const settings = await getOrCreateEmailSettings();
      res.json(settings);
    } catch (err) { next(err); }
  });

  // Update email notification settings
  router.put('/email', async (req, res, next) => {
    try {
      const { fromEmail, defaultRecipients, customMessage } = req.body;
      await getOrCreateEmailSettings(); // ensure row exists

      const updateData: Record<string, any> = {};
      if (fromEmail !== undefined) updateData.fromEmail = fromEmail;
      if (defaultRecipients !== undefined) updateData.defaultRecipients = defaultRecipients;
      if (customMessage !== undefined) updateData.customMessage = customMessage;

      await db.update(emailSettings)
        .set(updateData)
        .where(eq(emailSettings.id, DEFAULT_ID));

      const updated = await db.query.emailSettings.findFirst({
        where: eq(emailSettings.id, DEFAULT_ID),
      });
      res.json(updated);
    } catch (err) { next(err); }
  });

  // Send test email
  router.post('/test-email', async (req, res, next) => {
    try {
      const { to } = req.body;
      if (!to) throw new ApiError(400, '"to" email address is required');

      const settings = await getOrCreateEmailSettings();
      await sendTestEmail(to, settings.fromEmail || config.smtp.from, settings.customMessage);
      res.json({ success: true, message: `Test email sent to ${to}` });
    } catch (err) { next(err); }
  });

  return router;
}
