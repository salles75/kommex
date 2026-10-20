import { describe, expect, it } from 'vitest';

import { parseCnpjPayload, parseZipPayload } from './brazil-lookup';

describe('parseZipPayload', () => {
  it('reads a postal address', () => {
    expect(
      parseZipPayload({
        cep: '01310-100',
        logradouro: 'Avenida Paulista',
        complemento: 'de 1 a 610 - lado ímpar',
        bairro: 'Bela Vista',
        localidade: 'São Paulo',
        uf: 'sp',
      }),
    ).toMatchObject({
      zipCode: '01310100',
      street: 'Avenida Paulista',
      city: 'São Paulo',
      state: 'SP',
    });
  });

  it('rejects an unknown postal code', () => {
    expect(parseZipPayload({ erro: true })).toBeNull();
  });
});

describe('parseCnpjPayload', () => {
  it('reads the company and its address', () => {
    expect(
      parseCnpjPayload({
        razao_social: 'Mercado Silva Ltda',
        nome_fantasia: 'Silva',
        email: 'Fiscal@Silva.com',
        ddd_telefone_1: '(11) 3333-4444',
        cep: '01310100',
        logradouro: 'Avenida Paulista',
        numero: '100',
        bairro: 'Bela Vista',
        municipio: 'São Paulo',
        uf: 'SP',
        descricao_situacao_cadastral: 'ATIVA',
      }),
    ).toMatchObject({
      legalName: 'Mercado Silva Ltda',
      tradeName: 'Silva',
      email: 'fiscal@silva.com',
      phone: '1133334444',
      number: '100',
      city: 'São Paulo',
    });
  });
});
