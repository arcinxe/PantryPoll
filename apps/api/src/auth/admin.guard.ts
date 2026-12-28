import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { DB, StocksyDatabase } from '../db/database.module';
import { resultRows } from '../db/query';

export const adminCookieName = 'stocksy_admin';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(DB) private readonly db: StocksyDatabase) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ cookies?: Record<string, string>; adminUserId?: string }>();
    const token = request.cookies?.[adminCookieName];
    if (!token) throw new UnauthorizedException('Administrator sign in required.');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const rows = resultRows<{ admin_user_id: string }>(await this.db.execute(sql`select admin_user_id from admin_sessions where token_hash = ${tokenHash} and expires_at > now()`));
    if (!rows[0]) throw new UnauthorizedException('Administrator session has expired.');
    request.adminUserId = rows[0].admin_user_id;
    return true;
  }
}
