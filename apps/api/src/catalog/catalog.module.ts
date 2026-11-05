import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ProductDeleteController, DeleteProductService } from './delete-product';
import { ProductPackagesController } from './packages.controller';

@Module({
  imports: [AuditModule],
  controllers: [CatalogController, ProductPackagesController, ProductDeleteController],
  providers: [CatalogService, DeleteProductService],
})
export class CatalogModule {}
