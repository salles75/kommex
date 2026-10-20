import { describe, expect, it } from 'vitest';

import { describeAuditEvent } from './audit-label';

describe('describeAuditEvent', () => {
  it('names cash, sales and stock in Portuguese', () => {
    expect(describeAuditEvent({ action: 'cash_session.closed' }).title).toBe('Turno de caixa fechado');
    expect(describeAuditEvent({ action: 'sales_order.created' }).title).toBe('Venda criada');
    expect(describeAuditEvent({ action: 'sales_order.confirmed' }).title).toBe('Venda confirmada');
    expect(describeAuditEvent({ action: 'product.deleted', payload: { name: 'Arroz tipo 1' } })).toEqual({
      title: 'Produto excluído',
      detail: 'Arroz tipo 1',
    });
    expect(
      describeAuditEvent({
        action: 'inventory.moved',
        payload: { type: 'RECEIPT', quantity: 2 },
      }),
    ).toEqual({ title: 'Entrada no estoque', detail: 'Quantidade 2' });
  });

  it('separates a cash supply from a withdrawal', () => {
    expect(
      describeAuditEvent({ action: 'cash_movement.created', payload: { kind: 'WITHDRAWAL', amount: 10 } }).title,
    ).toBe('Sangria no caixa');
    expect(
      describeAuditEvent({ action: 'cash_movement.created', payload: { kind: 'SUPPLY', amount: 10 } }).title,
    ).toBe('Suprimento no caixa');
  });
});
