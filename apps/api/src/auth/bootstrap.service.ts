import { Injectable, OnModuleInit } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import * as argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import { DB, StocksyDatabase } from '../db/database.module';
import { resultRows } from '../db/query';

@Injectable()
export class BootstrapService implements OnModuleInit {
  constructor(@Inject(DB) private readonly db: StocksyDatabase) {}

  async onModuleInit() {
    const existing = resultRows<{ id: string }>(await this.db.execute(sql`select id from admin_users limit 1`));
    if (existing.length) return;
    const username = process.env.ADMIN_USERNAME?.trim();
    const password = process.env.ADMIN_PASSWORD;
    if (!username || !password || password.length < 14 || password === 'change-this-before-first-start') {
      throw new Error('Set ADMIN_USERNAME and a unique ADMIN_PASSWORD of at least 14 characters before first start.');
    }
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.db.execute(sql`insert into admin_users(username, password_hash) values (${username}, ${passwordHash}) on conflict (username) do nothing`);
  }
}
