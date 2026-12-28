import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';

type Bucket = { count: number; resetAt: number };

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ ip?: string; method: string; path: string }>();
    if (request.path === '/api/health') return true;
    const login = request.path === '/api/admin/auth/login';
    const limit = login ? 8 : 120;
    const duration = login ? 15 * 60_000 : 60_000;
    const key = `${login ? 'login' : 'api'}:${request.ip ?? 'unknown'}`;
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) this.buckets.set(key, { count: 1, resetAt: now + duration });
    else if (++bucket.count > limit) throw new HttpException('Too many requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    if (this.buckets.size > 10_000) for (const [bucketKey, item] of this.buckets) if (item.resetAt <= now) this.buckets.delete(bucketKey);
    return true;
  }
}
