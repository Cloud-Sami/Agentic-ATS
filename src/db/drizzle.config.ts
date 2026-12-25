import 'dotenv/config';
import path from 'path';
import { defineConfig } from 'drizzle-kit';

const dbPath = path.resolve(process.env['SQLITE_DB_PATH'] || path.join(process.cwd(), 'ats_database.db'));

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: dbPath,
  },
});
