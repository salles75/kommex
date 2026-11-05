export type FiscalChannel = 'COUNTER' | 'ORDER' | 'FIELD';
export type FiscalDocumentKind = 'NFCE' | 'NFE';
export type TaxPayerType = 'CONTRIBUTOR' | 'EXEMPT' | 'NON_CONTRIBUTOR';

export function fiscalScenario(input: {
  channel: FiscalChannel;
  carrierName?: string | null;
  customer?: { taxPayerType?: TaxPayerType | null } | null;
  customerState?: string | null;
  issuerState?: string | null;
}): { kind: FiscalDocumentKind; reason: string } {
  if (input.carrierName?.trim()) {
    return {
      kind: 'NFE',
      reason:
        'Transporte por transportadora ou correio exige NF-e. A NFC-e não pode ser despachada.',
    };
  }
  if (input.customer?.taxPayerType === 'CONTRIBUTOR') {
    return {
      kind: 'NFE',
      reason: 'Cliente com inscrição de revenda é contribuinte e exige NF-e.',
    };
  }
  const customerState = input.customerState?.trim().toUpperCase();
  const issuerState = input.issuerState?.trim().toUpperCase();
  if (customerState && issuerState && customerState !== issuerState) {
    return {
      kind: 'NFE',
      reason: 'NFC-e é só interna. Cliente de outro estado emite NF-e.',
    };
  }
  if (input.channel === 'COUNTER' || input.channel === 'FIELD') {
    return {
      kind: 'NFCE',
      reason:
        'Varejo presencial ou entrega local para consumidor final emite NFC-e. O CPF na nota é opcional.',
    };
  }
  return {
    kind: 'NFE',
    reason:
      'Pedido do backoffice ou venda online emite NF-e, com destinatário, transportadora e impostos.',
  };
}
