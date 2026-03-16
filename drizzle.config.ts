import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';
import path from 'path';

const dataDir = path.resolve(process.env.DATA_DIR || './data');

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'sqlite',
  dbCredentials: {
    url: path.join(dataDir, 'monitor.db'),
  },
});
