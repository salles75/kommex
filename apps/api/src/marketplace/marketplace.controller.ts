import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Put, Query, StreamableFile } from '@nestjs/common';
import {
  CheckListingImageRequest,
  ConnectMarketplaceRequest,
  MarketplaceAttributeQuery,
  MarketplaceFeeQuery,
  MarketplacePerformanceQuery,
  MarketplacePricingPreviewRequest,
  MarketIntelligenceQuery,
  PublishListingRequest,
  SaveMarketplaceAppRequest,
  StartMarketplaceConnectRequest,
  UpdateListingRequest,
  UploadListingImageRequest,
  checkListingImageRequestSchema,
  connectMarketplaceRequestSchema,
  marketplaceAttributeQuerySchema,
  marketplaceFeeQuerySchema,
  marketplacePerformanceQuerySchema,
  marketplacePricingPreviewSchema,
  marketIntelligenceQuerySchema,
  publishListingRequestSchema,
  saveMarketplaceAppRequestSchema,
  startMarketplaceConnectRequestSchema,
  updateListingRequestSchema,
  uploadListingImageRequestSchema,
} from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { assertPermission, AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { MarketplaceMedia } from './marketplace-media';
import { MarketplaceOrdersService } from './marketplace-orders';
import { MarketplacePerformanceService } from './marketplace-performance';
import { MarketplaceService } from './marketplace.service';
import { MarketIntelligenceService } from './market-intelligence.service';

@Controller('marketplace')
export class MarketplaceController {
  constructor(
    private readonly marketplace: MarketplaceService,
    private readonly media: MarketplaceMedia,
    private readonly intelligence: MarketIntelligenceService,
    private readonly orders: MarketplaceOrdersService,
    private readonly performance: MarketplacePerformanceService,
  ) {}

  @Get('performance')
  performanceReport(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(marketplacePerformanceQuerySchema)) query: MarketplacePerformanceQuery,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.performance.performance(principal.organizationId, query.days);
  }

  @Post('pricing-preview')
  pricingPreview(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(marketplacePricingPreviewSchema)) input: MarketplacePricingPreviewRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.performance.preview(input);
  }

  @Get('orders')
  ordersList(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'marketplace.manage');
    return this.orders.list(principal.organizationId);
  }

  @Post('orders/sync')
  ordersSync(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'marketplace.manage');
    return this.orders.sync(principal);
  }

  @Post('media')
  upload(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(uploadListingImageRequestSchema)) input: UploadListingImageRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.media.save(principal.organizationId, input.content);
  }

  @Post('media/link')
  checkLink(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(checkListingImageRequestSchema)) input: CheckListingImageRequest,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.media.checkLink(input.url);
  }

  @Get('media/:id')
  @Header('Cache-Control', 'private, max-age=86400')
  async read(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    assertPermission(principal, 'marketplace.manage');
    const bytes = await this.media.bytes(principal.organizationId, id);
    return new StreamableFile(bytes, { type: 'image/jpeg' });
  }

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

  @Get('fees')
  fees(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(marketplaceFeeQuerySchema)) query: MarketplaceFeeQuery,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.marketplace.fees(principal.organizationId, query);
  }

  @Get('intelligence')
  intelligenceReport(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(marketIntelligenceQuerySchema)) query: MarketIntelligenceQuery,
  ) {
    assertPermission(principal, 'marketplace.manage');
    return this.intelligence.report(principal.organizationId, query);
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
