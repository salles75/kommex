import {
  createCustomerRequestSchema,
  createSupplierRequestSchema,
  isValidCnpj,
  isValidCpf,
} from '@kommex/contracts';

describe('Brazilian document policy', () => {
  it('normalizes punctuation and validates CPF check digits', () => {
    const customer = createCustomerRequestSchema.parse({
      name: 'Maria da Silva',
      document: '529.982.247-25',
    });
    expect(customer.document).toBe('52998224725');
    expect(customer.kind).toBe('PERSON');
    expect(isValidCpf(customer.document!)).toBe(true);
    expect(isValidCpf('529.982.247-24')).toBe(false);
  });

  it('normalizes and infers a company CNPJ', () => {
    const supplier = createSupplierRequestSchema.parse({
      name: 'Fornecedor Exemplo',
      document: '11.222.333/0001-81',
    });
    expect(supplier.document).toBe('11222333000181');
    expect(supplier.kind).toBe('COMPANY');
    expect(isValidCnpj(supplier.document!)).toBe(true);
  });

  it('rejects a kind that conflicts with the document', () => {
    expect(() =>
      createCustomerRequestSchema.parse({
        name: 'Empresa Exemplo',
        document: '11.222.333/0001-81',
        kind: 'PERSON',
      }),
    ).toThrow(/requires kind COMPANY/);
  });
});
