import { Controller, Delete, Get, Post } from '@nestjs/common';

import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { MarketplaceOrdersService } from './marketplace-orders';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly orders: MarketplaceOrdersService) {}


  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.orders.notifications(principal.organizationId);
  }

  @Post('read')
  read(@CurrentTenant() principal: AuthenticatedUser) {
    return this.orders.markRead(principal.organizationId);
  }

  @Delete()
  clear(@CurrentTenant() principal: AuthenticatedUser) {
    return this.orders.clear(principal.organizationId);
  }
}
