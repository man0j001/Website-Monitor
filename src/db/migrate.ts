import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './connection.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function runMigrations() {
  migrate(db, { migrationsFolder: path.join(__dirname, 'migrations') });
}
