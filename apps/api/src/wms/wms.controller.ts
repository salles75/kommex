import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  CancelPickingTaskRequest,
  cancelPickingTaskRequestSchema,
  CompleteCheckRequest,
  completeCheckRequestSchema,
  CompletePickingTaskRequest,
  completePickingTaskRequestSchema,
  CreatePickingTaskRequest,
  createPickingTaskRequestSchema,
  CreateShipmentRequest,
  createShipmentRequestSchema,
  ScanAndCheckItemRequest,
  scanAndCheckItemRequestSchema,
  ScanAndPickItemRequest,
  scanAndPickItemRequestSchema,
  StartPickingRequest,
  startPickingRequestSchema,
} from '@kommex/contracts';
import { ZodValidationPipe } from '../common/http';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { WmsService } from './wms.service';

@Controller('wms')
export class WmsController {
  constructor(private readonly wms: WmsService) {}

  @Get('picking-tasks')
  async listPickingTasks(@CurrentTenant() user: AuthenticatedUser, @Query('status') status?: string) {
    return this.wms.listPickingTasks(user.organizationId, status);
  }

  @Get('picking-tasks/:id')
  async getPickingTask(@CurrentTenant() user: AuthenticatedUser, @Param('id') id: string) {
    return this.wms.getPickingTask(user.organizationId, id);
  }

  @Post('picking-tasks')
  async createPickingTask(
    @CurrentTenant() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPickingTaskRequestSchema)) body: CreatePickingTaskRequest,
  ) {
    return this.wms.createPickingTask(user, body);
  }

  @Post('picking-tasks/:id/start')
  async startPicking(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(startPickingRequestSchema)) body: StartPickingRequest,
  ) {
    return this.wms.startPicking(user, id);
  }

  @Post('picking-tasks/:id/scan')
  async scanAndPick(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(scanAndPickItemRequestSchema)) body: ScanAndPickItemRequest,
  ) {
    return this.wms.scanAndPick(user, id, body);
  }

  @Post('picking-tasks/:id/complete')
  async completePicking(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(completePickingTaskRequestSchema)) body: CompletePickingTaskRequest,
  ) {
    return this.wms.completePicking(user, id, body);
  }

  @Post('picking-tasks/:id/scan-check')
  async scanAndCheck(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(scanAndCheckItemRequestSchema)) body: ScanAndCheckItemRequest,
  ) {
    return this.wms.scanAndCheck(user, id, body);
  }

  @Post('picking-tasks/:id/complete-check')
  async completeCheck(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(completeCheckRequestSchema)) body: CompleteCheckRequest,
  ) {
    return this.wms.completeCheck(user, id, body);
  }

  @Post('picking-tasks/:id/cancel')
  async cancelPickingTask(
    @CurrentTenant() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cancelPickingTaskRequestSchema)) body: CancelPickingTaskRequest,
  ) {
    return this.wms.cancelPickingTask(user, id, body);
  }

  @Post('shipments')
  async createShipment(@CurrentTenant() user: AuthenticatedUser, @Body(new ZodValidationPipe(createShipmentRequestSchema)) body: CreateShipmentRequest) {
    return this.wms.createShipment(user, body);
  }
}
