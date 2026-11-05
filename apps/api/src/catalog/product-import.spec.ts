import { buildProductExport, buildProductTemplate, parseImportMoney, parseProductKind, parseProductStatus, readProductImport } from './product-import';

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
        ...emptyTax(),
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
        ...emptyTax(),
      },
    ]);
  });

  it('keeps optional tax columns and rejects a short NCM', async () => {
    const template = await buildProductTemplate();
    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    await workbook.xlsx.load(Buffer.from(template.contentBase64, 'base64') as never);
    const sheet = workbook.getWorksheet('Produtos');
    sheet?.addRow([
      'Cimento',
      'Produto',
      'À venda',
      'Obra',
      'UN',
      '45,00',
      '',
      '',
      '25232910',
      '0500100',
      '0',
      '5102',
      '6102',
      '00',
      '102',
      '18',
      '01',
      '1,65',
      '01',
      '7,60',
    ]);
    const content = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
    const [row] = await readProductImport(content);
    expect(row).toMatchObject({
      ncm: '25232910',
      cest: '0500100',
      originCode: '0',
      cfopInternal: '5102',
      cfopInterstate: '6102',
      icmsCst: '00',
      icmsCsosn: '102',
      icmsRate: '18.0000',
      pisCst: '01',
      pisRate: '1.6500',
      cofinsCst: '01',
      cofinsRate: '7.6000',
    });

    sheet?.addRow(['Areia', 'Produto', 'À venda', '', 'UN', '10', '', '', '123']);
    const broken = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
    await expect(readProductImport(broken)).rejects.toThrow(/NCM/);
  });

  it('writes the current stock rows with the same tax headers', async () => {
    const file = await buildProductExport([
      {
        sku: 'P-1',
        name: 'Cimento',
        kind: 'PRODUCT',
        status: 'ACTIVE',
        category: 'Obra',
        unit: 'UN',
        price: '45.0000',
        costPrice: null,
        barcode: null,
        ncm: '25232910',
        cest: null,
        originCode: '0',
        cfopInternal: '5102',
        cfopInterstate: null,
        icmsCst: null,
        icmsCsosn: null,
        icmsRate: '18.0000',
        pisCst: null,
        pisRate: null,
        cofinsCst: null,
        cofinsRate: null,
      },
    ]);
    const { Workbook } = await import('exceljs');
    const workbook = new Workbook();
    await workbook.xlsx.load(Buffer.from(file.contentBase64, 'base64') as never);
    const sheet = workbook.getWorksheet('Produtos');
    expect(sheet?.getRow(1).getCell(10).value).toBe('NCM');
    expect(sheet?.getRow(2).getCell(1).value).toBe('P-1');
    expect(sheet?.getRow(2).getCell(10).value).toBe('25232910');
    expect(sheet?.getRow(2).getCell(17).value).toBe('18,0000');
  });
});

function emptyTax() {
  return {
    ncm: null,
    cest: null,
    originCode: null,
    cfopInternal: null,
    cfopInterstate: null,
    icmsCst: null,
    icmsCsosn: null,
    icmsRate: null,
    pisCst: null,
    pisRate: null,
    cofinsCst: null,
    cofinsRate: null,
  };
}
