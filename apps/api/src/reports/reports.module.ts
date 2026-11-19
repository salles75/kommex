import { Controller, Get, Module, Query } from '@nestjs/common';
import {
  AbcReportExportQuery,
  AbcReportQuery,
  ReportPeriodExportQuery,
  ReportPeriodQuery,
  SalesDayQuery,
  abcReportExportQuerySchema,
  abcReportQuerySchema,
  reportPeriodExportQuerySchema,
  reportPeriodQuerySchema,
  salesDayQuerySchema,
} from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  loadCommissions,
  loadReplenishment,
  loadSalesCharts,
  loadSalesDay,
  loadAbcReport,
  loadSalesReport,
  loadStockReport,
} from './report-queries';
import { exportAbcReport, exportSalesReport, exportStockReport } from './report-export';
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

  @Get('sales/export')
  async salesExport(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(reportPeriodExportQuerySchema)) query: ReportPeriodExportQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return exportSalesReport(this.database, principal.organizationId, query.from, query.to, query.format);
  }

  @Get('sales')
  async sales(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(reportPeriodQuerySchema)) query: ReportPeriodQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadSalesReport(this.database, principal.organizationId, query.from, query.to);
  }

  @Get('abc/export')
  async abcExport(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(abcReportExportQuerySchema)) query: AbcReportExportQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return exportAbcReport(this.database, principal.organizationId, query, query.format);
  }

  @Get('abc')
  async abc(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(abcReportQuerySchema)) query: AbcReportQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadAbcReport(this.database, principal.organizationId, query);
  }

  @Get('stock/export')
  async stockExport(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(reportPeriodExportQuerySchema)) query: ReportPeriodExportQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return exportStockReport(this.database, principal.organizationId, query.from, query.to, query.format);
  }

  @Get('stock')
  async stock(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(reportPeriodQuerySchema)) query: ReportPeriodQuery,
  ) {
    assertPermission(principal, 'reports.read');
    return loadStockReport(this.database, principal.organizationId, query.from, query.to);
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
