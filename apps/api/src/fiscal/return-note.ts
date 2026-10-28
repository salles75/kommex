import Decimal from 'decimal.js';

// CFOP de devolução: entrada 1202/2202 na venda, saída 5202/6202 na compra.

export type ReturnSubject = 'SALE' | 'PURCHASE';

export function returnNoteRule(subject: ReturnSubject, interstate: boolean): {
  cfop: string;
  direction: 'ENTRADA' | 'SAIDA';
  nature: string;
} {
  if (subject === 'SALE') {
    return {
      cfop: interstate ? '2202' : '1202',
      direction: 'ENTRADA',
      nature: 'Devolução de venda de mercadoria',
    };
  }
  return {
    cfop: interstate ? '6202' : '5202',
    direction: 'SAIDA',
    nature: 'Devolução de compra para comercialização',
  };
}

export function statesAreInterstate(
  issuerState: string | null | undefined,
  counterpartState: string | null | undefined,
): boolean | null {
  const issuer = issuerState?.trim().toUpperCase() ?? '';
  const counterpart = counterpartState?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(issuer) || !/^[A-Z]{2}$/.test(counterpart)) return null;
  return issuer !== counterpart;
}

export function selectReturnReference(
  documents: Array<{
    id: string;
    accessKey: string | null;
    items: Array<{ productId: string; quantity: string }>;
  }>,
  returned: Array<{ productId: string; quantity: string }>,
): { id: string; accessKey: string } | { error: string } {
  const usable = documents.filter((document) => document.accessKey != null && /^\d{44}$/.test(document.accessKey));
  if (!usable.length) {
    return {
      error:
        'A nota original não tem chave de acesso de 44 dígitos. Sem ela a devolução não pode ser referenciada.',
    };
  }
  const covers = usable.filter((document) =>
    returned.every((item) => {
      const quantity = document.items
        .filter((line) => line.productId === item.productId)
        .reduce((sum, line) => sum.plus(line.quantity), new Decimal(0));
      return quantity.greaterThanOrEqualTo(item.quantity);
    }),
  );
  const chosen = covers[0];
  if (!chosen?.accessKey) {
    return {
      error: 'Os itens devolvidos não cabem numa única nota original. Separe a devolução por nota.',
    };
  }
  return { id: chosen.id, accessKey: chosen.accessKey };
}
