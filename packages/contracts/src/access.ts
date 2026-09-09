import { z } from 'zod';

export const permissionSchema = z.enum([
  'catalog.privileged_fields',
  'customers.privileged_fields',
  'suppliers.privileged_fields',
  'pricing.write',
  'pricing.discount.override',
  'inventory.adjust',
  'inventory.locations.write',
  'inventory.transfers.close',
  'purchases.status',
  'purchases.nfe.import',
  'sales.cancel',
  'returns.close',
  'audit.read',
  'wms.picking.create',
  'wms.picking.execute',
  'wms.picking.cancel',
  'wms.shipment.create',
]);
export type Permission = z.infer<typeof permissionSchema>;
