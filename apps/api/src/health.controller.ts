import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, StocksyDatabase } from './db/database.module';

@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: StocksyDatabase) {}

  @Get()
  async getHealth() {
    try { await this.db.execute(sql`select 1`); return { status: 'ok' }; }
    catch { throw new ServiceUnavailableException('Database is unavailable.'); }
  }
}
