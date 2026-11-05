import { Controller, Get, Module, Query } from '@nestjs/common';
import { SalesDayQuery, salesDayQuerySchema } from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { loadCommissions, loadReplenishment, loadSalesCharts, loadSalesDay } from './report-queries';
import { buildReportsWorkbook } from './report-workbook';

@Controller('reports')
export class ReportsController {
  constructor(private readonly database: DatabaseService) {}

  @Get('sales-day')
  async salesDay(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadSalesDay(this.database, principal.organizationId, query.date, query.span === '7' ? 7 : 1);
  }

  @Get('charts')
  async charts(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadSalesCharts(this.database, principal.organizationId, query.date);
  }

  @Get('export')
  async export(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return buildReportsWorkbook(
      this.database,
      principal.organizationId,
      query.date,
      query.span === '7' ? 7 : 1,
    );
  }

  @Get('commissions')
  async commissions(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadCommissions(this.database, principal.organizationId, query.date);
  }

  @Get('replenishment')
  async replenishment(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'reports.read');
    return loadReplenishment(this.database, principal.organizationId);
  }
}

@Module({
  controllers: [ReportsController],
})
export class ReportsModule {}
