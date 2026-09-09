import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  CancelPickingTaskRequest,
  cancelPickingTaskRequestSchema,
  CompletePickingTaskRequest,
  completePickingTaskRequestSchema,
  CreatePickingTaskRequest,
  createPickingTaskRequestSchema,
  CreateShipmentRequest,
  createShipmentRequestSchema,
  ScanAndPickItemRequest,
  scanAndPickItemRequestSchema,
  StartPickingRequest,
  startPickingRequestSchema,
} from '@kommex/contracts';
import { zodValidate } from '../common/zod';
import { Authn, AuthenticatedUser } from '../identity/identity.module';
import { WmsService } from './wms.service';

@Controller('wms')
export class WmsController {
  constructor(private readonly wms: WmsService) {}

  @Get('picking-tasks')
  async listPickingTasks(@Authn() user: AuthenticatedUser, @Query('status') status?: string) {
    return this.wms.listPickingTasks(user.organizationId, status);
  }

  @Get('picking-tasks/:id')
  async getPickingTask(@Authn() user: AuthenticatedUser, @Param('id') id: string) {
    return this.wms.getPickingTask(user.organizationId, id);
  }

  @Post('picking-tasks')
  async createPickingTask(
    @Authn() user: AuthenticatedUser,
    @Body() body: CreatePickingTaskRequest,
  ) {
    const input = zodValidate(createPickingTaskRequestSchema, body);
    return this.wms.createPickingTask(user, input);
  }

  @Post('picking-tasks/:id/start')
  async startPicking(
    @Authn() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: StartPickingRequest,
  ) {
    zodValidate(startPickingRequestSchema, body);
    return this.wms.startPicking(user, id);
  }

  @Post('picking-tasks/:id/scan')
  async scanAndPick(
    @Authn() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: ScanAndPickItemRequest,
  ) {
    const input = zodValidate(scanAndPickItemRequestSchema, body);
    return this.wms.scanAndPick(user, id, input);
  }

  @Post('picking-tasks/:id/complete')
  async completePicking(
    @Authn() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CompletePickingTaskRequest,
  ) {
    const input = zodValidate(completePickingTaskRequestSchema, body);
    return this.wms.completePicking(user, id, input);
  }

  @Post('picking-tasks/:id/cancel')
  async cancelPickingTask(
    @Authn() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: CancelPickingTaskRequest,
  ) {
    const input = zodValidate(cancelPickingTaskRequestSchema, body);
    return this.wms.cancelPickingTask(user, id, input);
  }

  @Post('shipments')
  async createShipment(@Authn() user: AuthenticatedUser, @Body() body: CreateShipmentRequest) {
    const input = zodValidate(createShipmentRequestSchema, body);
    return this.wms.createShipment(user, input);
  }
}
