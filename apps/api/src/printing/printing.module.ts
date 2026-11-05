import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  CreatePrinterRequest,
  PrintQuoteRequest,
  createPrinterRequestSchema,
  printQuoteRequestSchema,
  updatePrinterRequestSchema,
  UpdatePrinterRequest,
} from '@kommex/contracts';
import { z } from 'zod';

import { ZodValidationPipe } from '../common/http';
import { DatabaseModule } from '../database/database.module';
import { assertPermission, AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { PrintingService } from './printing.service';

const saleKindSchema = z.enum(['RECEIPT', 'INVOICE']);

@Controller('printing')
export class PrintingController {
  constructor(private readonly printing: PrintingService) {}

  @Get('devices')
  devices(@CurrentTenant() _principal: AuthenticatedUser) {
    return this.printing.listDevices();
  }

  @Get('printers')
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.printing.list(principal.organizationId);
  }

  @Post('printers')
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPrinterRequestSchema)) input: CreatePrinterRequest,
  ) {
    assertPermission(principal, 'organization.write');
    return this.printing.create(principal, input);
  }

  @Patch('printers/:id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePrinterRequestSchema)) input: UpdatePrinterRequest,
  ) {
    assertPermission(principal, 'organization.write');
    return this.printing.update(principal, id, input);
  }

  @Post('quotes')
  quote(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(printQuoteRequestSchema)) input: PrintQuoteRequest,
  ) {
    return this.printing.quote(principal, input);
  }

  @Post('sales/:id/print')
  printSale(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('kind', new ZodValidationPipe(saleKindSchema)) kind: 'RECEIPT' | 'INVOICE',
  ) {
    return this.printing.spoolSale(principal, id, kind);
  }

  @Get('sales/:id/slip')
  paymentSlip(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.printing.paymentSlip(principal, id);
  }

  @Get('sales/:id')
  sale(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('kind', new ZodValidationPipe(saleKindSchema)) kind: 'RECEIPT' | 'INVOICE',
  ) {
    return this.printing.sale(principal, id, kind);
  }
}

@Module({
  imports: [DatabaseModule],
  controllers: [PrintingController],
  providers: [PrintingService],
})
export class PrintingModule {}
