import { describe, expect, it } from 'vitest';

import {
  ApiError,
  collectionFrom,
  httpError,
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

  it('reads a customer from the shared contract and rejects an alias payload', () => {
    expect(
      normalizeCustomers({
        data: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Empresa Exemplo',
            document: '00000000000100',
            phone: '11999999999',
            city: 'São Paulo',
            state: 'SP',
            status: 'ACTIVE',
            createdAt: '2026-10-20T12:00:00.000Z',
          },
        ],
      }),
    ).toEqual([
      expect.objectContaining({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Empresa Exemplo',
        document: '00000000000100',
        email: null,
        phone: '11999999999',
        city: 'São Paulo',
        state: 'SP',
        status: 'ACTIVE',
      }),
    ]);
    expect(() =>
      normalizeCustomers({
        data: [{ id: 'customer-1', nome: 'Empresa Exemplo' }],
      }),
    ).toThrow(ApiError);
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
        code: null,
        description: null,
        zipCode: null,
        street: null,
        number: null,
        complement: null,
        district: null,
        city: null,
        state: null,
        contactName: null,
        phone: null,
        notes: null,
        active: true,
      },
    ]);
  });

  it('normalizes expanded product fields returned by the API', () => {
    expect(
      normalizeProducts([
        {
          id: '22222222-2222-4222-8222-222222222222',
          sku: 'SKU-1',
          code: 'SKU-1',
          name: 'Produto',
          category: 'Mercearia',
          price: 12.5,
          minimumStock: 4,
          minimumStockMode: 'MANUAL',
          status: 'ACTIVE',
          active: true,
          createdAt: '2026-10-20T12:00:00.000Z',
          updatedAt: '2026-10-20T12:00:00.000Z',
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

  it('reads a supplier from the shared contract', () => {
    const supplier = {
      id: '33333333-3333-4333-8333-333333333333',
      code: 'F-1',
      kind: 'COMPANY',
      name: 'Fornecedor',
      tradeName: null,
      document: null,
      stateRegistration: null,
      municipalRegistration: null,
      taxPayerType: 'CONTRIBUTOR',
      contactName: null,
      email: null,
      phone: null,
      mobile: null,
      zipCode: null,
      street: null,
      number: null,
      complement: null,
      district: null,
      city: 'Recife',
      state: 'PE',
      country: 'Brasil',
      notes: null,
      status: 'ACTIVE',
      createdAt: '2026-10-20T12:00:00.000Z',
      updatedAt: '2026-10-20T12:00:00.000Z',
    };
    expect(normalizeSuppliers({ data: { items: [supplier] } })[0]).toEqual(
      expect.objectContaining({
        id: supplier.id,
        name: 'Fornecedor',
        city: 'Recife',
        state: 'PE',
        taxPayerType: 'CONTRIBUTOR',
      }),
    );
    expect(normalizeSupplier({ data: { supplier: { ...supplier, kind: 'PERSON' } } }).kind).toBe(
      'PERSON',
    );
  });

  it('reads a purchase order from the shared contract', () => {
    const order = {
      id: '44444444-4444-4444-8444-444444444444',
      number: 'PC-1',
      supplierId: '33333333-3333-4333-8333-333333333333',
      supplierName: 'Fornecedor',
      warehouseId: '55555555-5555-4555-8555-555555555555',
      warehouseName: 'Principal',
      status: 'APPROVED',
      total: 11,
      notes: null,
      createdBy: '66666666-6666-4666-8666-666666666666',
      approvedBy: null,
      approvedAt: null,
      receivedBy: null,
      receivedAt: null,
      canceledBy: null,
      canceledAt: null,
      createdAt: '2026-10-20T12:00:00.000Z',
      updatedAt: '2026-10-20T12:00:00.000Z',
      items: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          productId: '22222222-2222-4222-8222-222222222222',
          productName: 'Produto',
          sku: 'SKU-1',
          quantity: 2,
          unitCost: 5.5,
          lineTotal: 11,
          createdAt: '2026-10-20T12:00:00.000Z',
        },
      ],
    };
    expect(normalizePurchaseOrders({ data: { items: [order] } })[0]).toEqual(
      expect.objectContaining({
        supplierName: 'Fornecedor',
        warehouseName: 'Principal',
        status: 'APPROVED',
        total: 11,
      }),
    );
    expect(normalizePurchaseOrder({ data: { purchaseOrder: order } }).items[0]).toEqual(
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
    expect(
      readApiMessage({
        type: 'https://kommex.local/problems/fiscal-data-missing',
        code: 'FISCAL_DATA_MISSING',
        detail: 'Fiscal data missing: organization.document, branch.state, branch.city, items.0.cfop',
      }),
    ).toBe('Faltam dados fiscais: CNPJ da empresa, UF da filial, cidade da filial, CFOP do produto.');
    expect(
      readApiMessage({
        code: 'FISCAL_DATA_MISSING',
        detail: 'Falta a UF da empresa ou da outra parte para definir o CFOP da devolução.',
      }),
    ).toBe('Falta a UF da empresa ou da outra parte para definir o CFOP da devolução.');
  });

  it('keeps a wrong password simple and opens the technical detail for a server failure', () => {
    const login = httpError({ message: 'Invalid credentials' }, 401);
    expect(login.message).toBe('E-mail ou senha não conferem. Confira a organização, o e-mail e a senha.');
    expect(login.detail).toBeNull();

    const fields = httpError(
      { message: 'One or more fields are invalid', errors: { email: ['Invalid email'] } },
      400,
    );
    expect(fields.message).toContain('E-mail');
    expect(fields.detail).toBeNull();

    const server = httpError({ message: 'Cannot read properties of undefined', stack: 'TypeError: boom' }, 500);
    expect(server.message).toBe('Não foi possível concluir a operação.');
    expect(server.detail).toContain('HTTP 500');
    expect(server.detail).toContain('Cannot read properties of undefined');
  });
});
