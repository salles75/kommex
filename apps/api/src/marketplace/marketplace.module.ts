import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ConnectMarketplaceRequest,
  MarketplaceAttributeQuery,
  PublishListingRequest,
  SaveMarketplaceAppRequest,
  StartMarketplaceConnectRequest,
  UpdateListingRequest,
  connectMarketplaceRequestSchema,
  marketplaceAttributeQuerySchema,
  publishListingRequestSchema,
  saveMarketplaceAppRequestSchema,
  startMarketplaceConnectRequestSchema,
  updateListingRequestSchema,
} from '@kommex/contracts';

import { AuditModule } from '../audit/audit.module';
import { ZodValidationPipe } from '../common/http';
import { DatabaseModule } from '../database/database.module';
import { assertPermission, AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { MarketplaceService } from './marketplace.service';

@Controller('marketplace')
export class MarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get('apps')
  apps(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.apps(principal.organizationId);
  }

  @Put('apps')
  saveApp(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(saveMarketplaceAppRequestSchema)) input: SaveMarketplaceAppRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.saveApp(principal, input);
  }

  @Get('attributes')
  attributes(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(marketplaceAttributeQuerySchema)) query: MarketplaceAttributeQuery,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.attributes(principal.organizationId, query.channel, query.categoryId);
  }

  @Get('logistics')
  logistics(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.logistics(principal.organizationId);
  }

  @Get()
  overview(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.overview(principal.organizationId);
  }

  @Post('connect/start')
  start(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(startMarketplaceConnectRequestSchema))
    input: StartMarketplaceConnectRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.start(principal, input.channel);
  }

  @Post('connect')
  connect(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(connectMarketplaceRequestSchema)) input: ConnectMarketplaceRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.connect(principal, input);
  }

  @Post('accounts/:id/disconnect')
  disconnect(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.disconnect(principal, id);
  }

  @Post('listings')
  publish(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(publishListingRequestSchema)) input: PublishListingRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.publish(principal, input);
  }

  @Put('listings/:id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateListingRequestSchema)) input: UpdateListingRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.update(principal, id, input);
  }

  @Post('listings/:id/sync')
  sync(@CurrentTenant() principal: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.sync(principal, id);
  }

  @Post('listings/:id/pause')
  pause(@CurrentTenant() principal: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.pause(principal, id);
  }

  @Post('listings/:id/activate')
  activate(@CurrentTenant() principal: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.activate(principal, id);
  }
}

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [MarketplaceController],
  providers: [MarketplaceService],
})
export class MarketplaceModule {}
