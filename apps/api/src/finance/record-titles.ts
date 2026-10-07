import Decimal from 'decimal.js';
import { and, eq } from 'drizzle-orm';

import { databaseDecimal, toDecimal } from '../common/numeric';
import { customers, payables, receivables, suppliers } from '../database/schema';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { addIsoDays, splitInstallments } from './titles';

export async function createReceivables(
  tx: AppTransaction,
  input: {
    organizationId: string;
    customerId: string;
    salesOrderId: string;
    amount: Decimal.Value;
    installmentCount: number;
    now?: Date;
  },
): Promise<void> {
  const amount = toDecimal(input.amount);
  if (amount.lessThanOrEqualTo(0)) return;
  const [customer] = await tx
    .select({ paymentTermsDays: customers.paymentTermsDays })
    .from(customers)
    .where(and(eq(customers.organizationId, input.organizationId), eq(customers.id, input.customerId)))
    .limit(1);
  const interval = customer?.paymentTermsDays ?? 0;
  const now = input.now ?? new Date();
  const parts = splitInstallments(amount, input.installmentCount);
  await tx.insert(receivables).values(
    parts.map((part, index) => ({
      organizationId: input.organizationId,
      customerId: input.customerId,
      salesOrderId: input.salesOrderId,
      installment: index + 1,
      amount: part.toFixed(4),
      balance: part.toFixed(4),
      dueDate: addIsoDays(now, interval * (index + 1)),
    })),
  );
}

export async function createPayable(
  tx: AppTransaction,
  input: {
    organizationId: string;
    supplierId: string;
    purchaseOrderId: string;
    amount: Decimal.Value;
    now?: Date;
  },
): Promise<void> {
  const amount = toDecimal(input.amount);
  if (amount.lessThanOrEqualTo(0)) return;
  const existing = await tx.query.payables.findFirst({
    where: and(
      eq(payables.organizationId, input.organizationId),
      eq(payables.purchaseOrderId, input.purchaseOrderId),
    ),
  });
  if (existing) return;
  const [supplier] = await tx
    .select({ paymentTermsDays: suppliers.paymentTermsDays })
    .from(suppliers)
    .where(and(eq(suppliers.organizationId, input.organizationId), eq(suppliers.id, input.supplierId)))
    .limit(1);
  await tx.insert(payables).values({
    organizationId: input.organizationId,
    supplierId: input.supplierId,
    purchaseOrderId: input.purchaseOrderId,
    amount: databaseDecimal(amount, 'amount'),
    balance: databaseDecimal(amount, 'amount'),
    dueDate: addIsoDays(input.now ?? new Date(), supplier?.paymentTermsDays ?? 0),
  });
}
