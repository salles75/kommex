export type SectionTone = 'ready' | 'needed' | 'later';

export interface ProductDraft {
  name: string;
  kind: string;
  barcode: string;
  price: string;
  costPrice: string;
  markupPercent: string;
  ncm: string;
  trackStock: boolean;
  grossWeight: string;
  netWeight: string;
}

export interface SectionSignal {
  id: string;
  label: string;
  tone: SectionTone;
  note: string;
}

export function productSectionSignals(draft: ProductDraft): SectionSignal[] {
  const nameOk = draft.name.trim().length >= 2;
  const service = draft.kind === 'SERVICE';
  const price = Number(draft.price);
  const priceOk = draft.price.trim() !== '' && Number.isFinite(price) && price >= 0;
  const hasCost = draft.costPrice.trim() !== '';
  const hasMarkup = draft.markupPercent.trim() !== '';
  const hasBarcode = draft.barcode.trim() !== '';
  const hasNcm = draft.ncm.trim() !== '';
  const gross = Number(draft.grossWeight);
  const net = Number(draft.netWeight);
  const weightConflict =
    draft.grossWeight.trim() !== '' &&
    draft.netWeight.trim() !== '' &&
    Number.isFinite(gross) &&
    Number.isFinite(net) &&
    net > gross;
  const priceNote = !priceOk
    ? 'Sem preço de venda, o pedido não pode ser montado.'
    : hasCost && hasMarkup
      ? 'Custo e margem definem o preço ao salvar. A compra troca o custo; o preço muda de novo em Atualizar pelo markup.'
      : !hasCost
        ? 'Sem custo, a compra recebida não tem valor para atualizar neste item.'
        : 'Sem margem, a compra troca o custo e o preço de venda continua o que você digitou.';

  return [
    {
      id: 'identificacao',
      label: 'Identificação',
      tone: !nameOk ? 'needed' : !service && !hasBarcode ? 'later' : 'ready',
      note: !nameOk
        ? 'O nome é o que aparece na venda, no caixa e no estoque.'
        : !service && !hasBarcode
          ? 'Sem código de barras, o leitor do caixa não acha este item.'
          : 'Nome pronto para venda, caixa e estoque.',
    },
    {
      id: 'precos',
      label: 'Preços',
      tone: !priceOk ? 'needed' : hasCost && hasMarkup ? 'ready' : 'later',
      note: priceNote,
    },
    {
      id: 'estoque',
      label: 'Estoque',
      tone: 'ready',
      note: service
        ? 'Serviço não baixa estoque.'
        : draft.trackStock
          ? 'O pedido reserva a quantidade no depósito escolhido.'
          : 'Sem controle, o pedido não reserva este item.',
    },
    {
      id: 'fiscal',
      label: 'Fiscal',
      tone: service || hasNcm ? 'ready' : 'later',
      note: service || hasNcm ? 'Nada obrigatório nesta etapa.' : 'A nota deste produto pede o NCM.',
    },
    {
      id: 'logistica',
      label: 'Logística',
      tone: weightConflict ? 'needed' : 'ready',
      note: weightConflict
        ? 'O peso líquido não pode passar do peso bruto.'
        : 'Peso e medida só entram na hora do frete.',
    },
    {
      id: 'observacoes',
      label: 'Observações',
      tone: 'ready',
      note: 'Anotação interna. O cliente não vê.',
    },
  ];
}
