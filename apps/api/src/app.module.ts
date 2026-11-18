import { Controller, Get, Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { CatalogModule } from './catalog/catalog.module';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DatabaseModule } from './database/database.module';
import { DatabaseService } from './database/database.service';
import { IdentityModule, Public } from './identity/identity.module';
import { InventoryModule } from './inventory/inventory.module';
import { PricingModule } from './pricing/pricing.module';
import { PurchasesModule } from './purchases/purchases.module';
import { ReturnsModule } from './returns/returns.module';
import { SalesModule } from './sales/sales.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { TenantsModule } from './tenants/tenants.module';
import { CashModule } from './cash/cash.module';
import { FinanceModule } from './finance/finance.module';
import { FiscalModule } from './fiscal/fiscal.module';
import { InventoryCountsModule } from './inventory/counts.module';
import { PrintingModule } from './printing/printing.module';
import { ReportsModule } from './reports/reports.module';
import { UsersModule } from './users/users.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { BackupModule } from './backup/backup.module';
import { SystemModule } from './system/system.module';
import { WmsModule } from './wms/wms.module';

@Controller('actuator')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Public()
  @Get('health')
  async health() {
    await this.database.pool.query('SELECT 1');
    return { status: 'UP', service: 'kommex-api' };
  }
}

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    IdentityModule,
    TenantsModule,
    CustomersModule,
    SuppliersModule,
    CatalogModule,
    InventoryModule,
    SalesModule,
    PurchasesModule,
    PricingModule,
    ReturnsModule,
    DashboardModule,
    WmsModule,
    MarketplaceModule,
    CashModule,
    FinanceModule,
    FiscalModule,
    InventoryCountsModule,
    PrintingModule,
    ReportsModule,
    UsersModule,
    SystemModule,
    BackupModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
