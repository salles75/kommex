import { z } from 'zod';

export const dashboardSchema = z.object({
  customers: z.number().int().nonnegative(),
  activeProducts: z.number().int().nonnegative(),
  stockQuantity: z.number().nonnegative(),
  reservedStockQuantity: z.number().nonnegative().optional(),
  confirmedOrders: z.number().int().nonnegative(),
  confirmedRevenue: z.number().nonnegative(),
  suppliers: z.number().int().nonnegative().optional(),
  openPurchaseOrders: z.number().int().nonnegative().optional(),
  openTransfers: z.number().int().nonnegative().optional(),
  openReturns: z.number().int().nonnegative().optional(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const dashboardSummarySchema = dashboardSchema.pick({
  customers: true,
  activeProducts: true,
  stockQuantity: true,
  confirmedOrders: true,
  confirmedRevenue: true,
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
