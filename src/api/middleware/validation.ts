import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { ApiError } from './error-handler.js';

export function validate<T extends z.ZodSchema>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        next(new ApiError(400, err.issues.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ')));
        return;
      }
      next(err);
    }
  };
}

export const createSiteSchema = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url(),
  cronExpression: z.string().default('0 */6 * * *'),
  timezone: z.string().default('UTC'),
  viewports: z.array(z.object({
    width: z.number().int().min(320).max(3840),
    height: z.number().int().min(480).max(2160),
    label: z.string().min(1).max(50),
  })).min(1).default([{ width: 1920, height: 1080, label: 'desktop' }]),
  diffThreshold: z.number().min(0).max(1).default(0.0005),
  pixelThreshold: z.number().min(0).max(1).default(0.1),
  maskSelectors: z.array(z.string()).default([]),
  authConfig: z.any().nullable().default(null),
  waitBeforeCapture: z.number().int().min(0).max(120000).default(60000),
  scrollForLazy: z.boolean().default(true),
  dismissCookies: z.boolean().default(true),
  alertEmails: z.array(z.string().email()).default([]),
  alertOnRecovery: z.boolean().default(true),
});

export const updateSiteSchema = createSiteSchema.partial();
