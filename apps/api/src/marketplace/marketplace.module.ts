import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../database/database.module';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceCredentials } from './marketplace.credentials';

import { MarketplaceMedia } from './marketplace-media';
import { MarketplaceService } from './marketplace.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [MarketplaceController],
  providers: [MarketplaceCredentials, MarketplaceMedia, MarketplaceService],
})
export class MarketplaceModule {}


