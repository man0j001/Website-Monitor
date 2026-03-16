import 'dotenv/config';
import { z } from 'zod';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production']).default('development'),

  REDIS_HOST: z.string().default('127.0.0.1'),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().default(''),

  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z.coerce.boolean().default(false),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().default('Website Monitor <noreply@localhost>'),

  BROWSER_TYPE: z.enum(['chromium', 'firefox']).default('chromium'),
  HEADLESS: z.coerce.boolean().default(true),
  MAX_CONCURRENT_BROWSERS: z.coerce.number().default(3),

  DATA_DIR: z.string().default('./data'),
  MAX_RETAINED_RUNS: z.coerce.number().default(50),

  QUEUE_CONCURRENCY: z.coerce.number().default(3),
  QUEUE_MAX_RETRIES: z.coerce.number().default(2),
  QUEUE_RETRY_DELAY: z.coerce.number().default(30000),
});

const env = envSchema.parse(process.env);

const dataDir = path.resolve(rootDir, env.DATA_DIR);

export const config = {
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  rootDir,
  redis: {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
  },
  smtp: {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.SMTP_FROM,
  },
  playwright: {
    browserType: env.BROWSER_TYPE,
    headless: env.HEADLESS,
    maxConcurrentBrowsers: env.MAX_CONCURRENT_BROWSERS,
  },
  storage: {
    dataDir,
    screenshotDir: path.join(dataDir, 'screenshots'),
    dbPath: path.join(dataDir, 'monitor.db'),
    maxRetainedRuns: env.MAX_RETAINED_RUNS,
  },
  queue: {
    concurrency: env.QUEUE_CONCURRENCY,
    maxRetries: env.QUEUE_MAX_RETRIES,
    retryDelay: env.QUEUE_RETRY_DELAY,
  },
} as const;
