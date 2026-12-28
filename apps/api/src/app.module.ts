import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseModule } from './db/database.module';
import { HealthController } from './health.controller';
import { RateLimitGuard } from './rate-limit.guard';
import { StocksyController } from './stocksy.controller';
import { StocksyService } from './stocksy.service';
import { AdminGuard } from './auth/admin.guard';
import { BootstrapService } from './auth/bootstrap.service';

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, StocksyController],
  providers: [StocksyService, AdminGuard, BootstrapService, { provide: APP_GUARD, useClass: RateLimitGuard }]
})
export class AppModule {}
