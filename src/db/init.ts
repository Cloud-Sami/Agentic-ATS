import 'dotenv/config';
import { SQLITE_DB_PATH, initSqliteSchema, sqlite } from './index.ts';
import { ensureSeeded } from '../lib/seed.ts';

async function main() {
  initSqliteSchema();
  await ensureSeeded();
  const tables = sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all() as Array<{ name: string }>;
  console.log(`SQLite initialized at: ${SQLITE_DB_PATH}`);
  console.log(`Tables (${tables.length}): ${tables.map((t) => t.name).join(', ')}`);
}

main()
  .then(() => {
    sqlite.close();
    process.exit(0);
  })
  .catch((err) => {
    console.error('Database initialization failed:', err);
    sqlite.close();
    process.exit(1);
  });
