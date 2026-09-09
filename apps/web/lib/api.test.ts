import { describe, expect, it } from 'vitest';

import {
  ApiError,
  collectionFrom,
  normalizeCustomers,
  normalizePurchaseOrder,
  normalizePurchaseOrders,
  normalizeProducts,
  normalizeStock,
  normalizeSupplier,
  normalizeSuppliers,
  normalizeWarehouses,
  readApiMessage,
} from './api';

describe('API adapters', () => {
  it('accepts documented collection envelopes', () => {
    expect(collectionFrom({ data: { items: [{ id: '1' }] } })).toEqual([{ id: '1' }]);
  });

  it('normalizes documented and localized customer fields', () => {
    expect(
      normalizeCustomers({
        data: [
          {
            id: 'customer-1',
            nome: 'Empresa Exemplo',
            cpfCnpj: '00000000000100',
            telefone: '11999999999',
            endereco: { cidade: 'São Paulo', uf: 'SP' },
          },
        ],
      }),
    ).toEqual([
      expect.objectContaining({
        id: 'customer-1',
        name: 'Empresa Exemplo',
        document: '00000000000100',
        email: null,
        phone: '11999999999',
        city: 'São Paulo',
        state: 'SP',
        status: 'ACTIVE',
      }),
    ]);
  });

  it('does not invent a missing stock quantity', () => {
    expect(() =>
      normalizeStock([
        {
          id: 'stock-1',
          productId: 'product-1',
          productName: 'Produto',
          warehouseId: 'warehouse-1',
          warehouseName: 'Principal',
        },
      ]),
    ).toThrow(ApiError);
  });

  it('normalizes warehouses even when no stock balance exists', () => {
    expect(
      normalizeWarehouses([
        {
          id: 'warehouse-1',
          branchId: 'branch-1',
          branchName: 'Matriz',
          name: 'Depósito principal',
          active: true,
        },
      ]),
    ).toEqual([
      {
        id: 'warehouse-1',
        branchId: 'branch-1',
        branchName: 'Matriz',
        name: 'Depósito principal',
        active: true,
      },
    ]);
  });

  it('normalizes expanded product fields returned by the API', () => {
    expect(
      normalizeProducts([
        {
          id: 'product-1',
          sku: 'SKU-1',
          code: 'SKU-1',
          name: 'Produto',
          category: 'Mercearia',
          price: 12.5,
          minimumStock: 4,
          minimumStockMode: 'MANUAL',
          status: 'ACTIVE',
          active: true,
        },
      ])[0],
    ).toEqual(
      expect.objectContaining({
        category: 'Mercearia',
        price: 12.5,
        minimumStock: 4,
        code: 'SKU-1',
        status: 'ACTIVE',
      }),
    );
  });

  it('rejects an unknown collection shape', () => {
    expect(() => collectionFrom({ unexpected: [] })).toThrow(ApiError);
  });

  it('normalizes suppliers from direct and nested address fields', () => {
    expect(
      normalizeSuppliers({
        data: {
          items: [
            {
              id: 'supplier-1',
              kind: 'COMPANY',
              name: 'Fornecedor',
              taxPayerType: 'CONTRIBUTOR',
              address: { city: 'Recife', state: 'PE' },
              status: 'ACTIVE',
            },
          ],
        },
      })[0],
    ).toEqual(
      expect.objectContaining({
        id: 'supplier-1',
        name: 'Fornecedor',
        city: 'Recife',
        state: 'PE',
        taxPayerType: 'CONTRIBUTOR',
      }),
    );

    expect(
      normalizeSupplier({
        data: {
          supplier: {
            id: 'supplier-2',
            name: 'Pessoa Fornecedora',
            kind: 'PERSON',
            taxPayerType: 'NON_CONTRIBUTOR',
          },
        },
      }).kind,
    ).toBe('PERSON');
  });

  it('normalizes purchase orders and item totals from envelopes', () => {
    const payload = {
      data: {
        items: [
          {
            id: 'purchase-1',
            number: 'PC-1',
            supplier: { id: 'supplier-1', name: 'Fornecedor' },
            warehouse: { id: 'warehouse-1', name: 'Principal' },
            status: 'APPROVED',
            items: [
              {
                productId: 'product-1',
                productName: 'Produto',
                productSku: 'SKU-1',
                quantity: 2,
                unitCost: 5.5,
              },
            ],
          },
        ],
      },
    };
    expect(normalizePurchaseOrders(payload)[0]).toEqual(
      expect.objectContaining({
        supplierName: 'Fornecedor',
        warehouseName: 'Principal',
        status: 'APPROVED',
        total: 11,
      }),
    );
    expect(
      normalizePurchaseOrder({ data: { purchaseOrder: payload.data.items[0] } }).items[0],
    ).toEqual(
      expect.objectContaining({
        productName: 'Produto',
        productSku: 'SKU-1',
        lineTotal: 11,
      }),
    );
  });

  it('maps stable API problem codes to operator messages', () => {
    expect(
      readApiMessage({
        type: 'https://kommex.local/problems/credit-blocked',
        code: 'CREDIT_BLOCKED',
        detail: 'Customer credit limit exceeded',
      }),
    ).toBe('Limite de crédito insuficiente para esta venda.');
    expect(
      readApiMessage({
        type: 'https://kommex.local/problems/customer-blocked',
        detail: 'Customer is inactive or blocked',
      }),
    ).toBe('Cliente inativo ou bloqueado. A venda não pode seguir.');
    expect(
      readApiMessage({
        type: 'https://kommex.local/problems/forbidden',
        code: 'FORBIDDEN',
        detail: 'Missing permission: inventory.adjust',
      }),
    ).toBe('Você não tem permissão para esta operação.');
  });
});
