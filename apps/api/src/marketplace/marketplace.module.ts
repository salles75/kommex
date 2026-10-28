import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../database/database.module';
import { SalesModule } from '../sales/sales.module';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceOrdersService } from './marketplace-orders';
import { MarketplacePerformanceService } from './marketplace-performance';
import { NotificationsController } from './notifications.controller';
import { MarketplaceCredentials } from './marketplace.credentials';

import { MarketplaceMedia } from './marketplace-media';
import { MarketplaceService } from './marketplace.service';
import { MarketIntelligenceService } from './market-intelligence.service';

@Module({
  imports: [DatabaseModule, AuditModule, SalesModule],
  controllers: [MarketplaceController, NotificationsController],
  providers: [
    MarketplaceCredentials,
    MarketplaceMedia,
    MarketplaceService,
    MarketIntelligenceService,
    MarketplaceOrdersService,
    MarketplacePerformanceService,
  ],
})
export class MarketplaceModule {}


