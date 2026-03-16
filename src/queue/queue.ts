import { Queue } from 'bullmq';
import { config } from '../config.js';
import type { ScreenshotJobData } from './types.js';

export const redisConnection = {
  host: config.redis.host,
  port: config.redis.port,
  password: config.redis.password,
  maxRetriesPerRequest: null,
};

export const screenshotQueue = new Queue<ScreenshotJobData>('screenshot-jobs', {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: config.queue.maxRetries + 1,
    backoff: { type: 'exponential', delay: config.queue.retryDelay },
    removeOnComplete: { age: 86400, count: 1000 },
    removeOnFail: { age: 604800, count: 5000 },
  },
});
