import { HttpStatus, Injectable, Module } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DomainError, domainProblem } from '../common/http';
import { customers, salesOrders } from '../database/schema';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { confirmedCreditAvailable, creditAllowsOrder } from './credit.policy';

export const CREDIT_BLOCKED = 'CREDIT_BLOCKED';
export const CUSTOMER_BLOCKED = 'CUSTOMER_BLOCKED';

@Injectable()
export class CreditService {
  async assertCustomerActive(
    tx: AppTransaction,
    organizationId: string,
    customerId: string,
  ): Promise<void> {
    const customer = await this.lockCustomer(tx, organizationId, customerId);
    if (customer.status !== 'ACTIVE') {
      throw domainProblem(
        CUSTOMER_BLOCKED,
        'Customer is inactive or blocked',
        HttpStatus.CONFLICT,
      );
    }
  }

  async assertOrderAllowed(
    tx: AppTransaction,
    organizationId: string,
    customerId: string,
    orderTotal: Decimal.Value,
  ): Promise<void> {
    const customer = await this.lockCustomer(tx, organizationId, customerId);
    if (customer.status !== 'ACTIVE') {
      throw domainProblem(
        CUSTOMER_BLOCKED,
        'Customer is inactive or blocked',
        HttpStatus.CONFLICT,
      );
    }

    const [exposure] = await tx
      .select({
        total: sql<string>`coalesce(sum(${salesOrders.total}), 0)`,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.organizationId, organizationId),
          eq(salesOrders.customerId, customerId),
          eq(salesOrders.paymentMode, 'CREDIT'),
          inArray(salesOrders.status, ['CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED']),
        ),
      );
    const available = confirmedCreditAvailable(customer.creditLimit, exposure?.total ?? 0);
    if (!creditAllowsOrder(available, orderTotal)) {
      throw domainProblem(
        CREDIT_BLOCKED,
        'Customer credit limit exceeded',
        HttpStatus.CONFLICT,
      );
    }
  }

  private async lockCustomer(tx: AppTransaction, organizationId: string, customerId: string) {
    const [customer] = await tx
      .select({
        id: customers.id,
        status: customers.status,
        creditLimit: customers.creditLimit,
      })
      .from(customers)
      .where(and(eq(customers.organizationId, organizationId), eq(customers.id, customerId)))
      .for('update')
      .limit(1);
    if (!customer) {
      throw new DomainError('Customer not found', HttpStatus.NOT_FOUND);
    }
    return customer;
  }
}

@Module({
  providers: [CreditService],
  exports: [CreditService],
})
export class CreditModule {}
