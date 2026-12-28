import { Global, Inject, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema';

export const DB = Symbol('DB');
const DB_POOL = Symbol('DB_POOL');
export type StocksyDatabase = NodePgDatabase<typeof schema>;

@Injectable()
class DatabasePoolLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    { provide: DB_POOL, useFactory: () => new Pool({ connectionString: process.env.DATABASE_URL }) },
    { provide: DB, inject: [DB_POOL], useFactory: (pool: Pool) => drizzle(pool, { schema }) },
    DatabasePoolLifecycle
  ],
  exports: [DB]
})
export class DatabaseModule {}
