import { join } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import dotenv from 'dotenv';
dotenv.config({ path: join(process.cwd(), '../../.env') });

async function runMigrations() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query('CREATE SCHEMA IF NOT EXISTS drizzle');
    await migrate(drizzle(pool), { migrationsFolder: join(process.cwd(), 'drizzle') });
    console.log('Database migrations are up to date.');
  } finally {
    await pool.end();
  }
}

void runMigrations().catch((error: unknown) => {
  console.error('Database migration failed', error);
  process.exitCode = 1;
});
