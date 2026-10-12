import { buildProductTemplate, parseImportMoney, parseProductKind, parseProductStatus, readProductImport } from './product-import';

describe('product spreadsheet', () => {
  it('reads the fixed lists and decimal prices', () => {
    expect(parseProductKind('Serviço')).toBe('SERVICE');
    expect(parseProductStatus('Fora de venda')).toBe('INACTIVE');
    expect(parseImportMoney('12,50')).toBe('12.5000');
  });

  it('imports a filled template and ignores the instruction sheet', async () => {
    const template = await buildProductTemplate();
    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    await workbook.xlsx.load(Buffer.from(template.contentBase64, 'base64') as never);
    const sheet = workbook.getWorksheet('Produtos');
    sheet?.addRow(['Caderno', 'Produto', 'À venda', 'Papelaria', 'UN', 12.5, 8, '7891000000001']);
    sheet?.addRow(['Entrega', 'Serviço', 'Fora de venda', '', 'UN', '20,00', '', '']);
    const content = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);

    const rows = await readProductImport(content);

    expect(rows).toEqual([
      {
        name: 'Caderno',
        kind: 'PRODUCT',
        status: 'ACTIVE',
        category: 'Papelaria',
        unit: 'UN',
        price: '12.5000',
        costPrice: '8.0000',
        barcode: '7891000000001',
      },
      {
        name: 'Entrega',
        kind: 'SERVICE',
        status: 'INACTIVE',
        category: null,
        unit: 'UN',
        price: '20.0000',
        costPrice: null,
        barcode: null,
      },
    ]);
  });
});
