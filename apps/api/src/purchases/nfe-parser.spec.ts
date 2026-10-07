import { parseNfeXml } from './nfe-parser';

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">
  <NFe>
    <infNFe Id="NFe35200112345678000199550010000000011234567890">
      <ide>
        <nNF>1</nNF>
        <serie>1</serie>
        <dhEmi>2026-09-08T10:00:00-03:00</dhEmi>
      </ide>
      <emit>
        <CNPJ>11.222.333/0001-81</CNPJ>
        <xNome>Fornecedor XML Ltda</xNome>
        <IE>123456789</IE>
      </emit>
      <det nItem="1">
        <prod>
          <cProd>REF-LOJA-1</cProd>
          <cEAN>7891234567890</cEAN>
          <xProd>Produto da NF</xProd>
          <NCM>12345678</NCM>
          <uCom>UN</uCom>
          <qCom>10.0000</qCom>
          <vUnCom>5.5000</vUnCom>
          <vProd>55.00</vProd>
          <cEANTrib>SEM GTIN</cEANTrib>
        </prod>
      </det>
    </infNFe>
  </NFe>
</nfeProc>`;

describe('NF-e XML parser', () => {
  it('extracts supplier, access key and commercial items', () => {
    const parsed = parseNfeXml(SAMPLE_XML);
    expect(parsed.accessKey).toBe('35200112345678000199550010000000011234567890');
    expect(parsed.number).toBe('1');
    expect(parsed.supplierDocument).toBe('11222333000181');
    expect(parsed.supplierName).toBe('Fornecedor XML Ltda');
    expect(parsed.items).toEqual([
      expect.objectContaining({
        itemNumber: 1,
        sku: 'REF-LOJA-1',
        barcode: '7891234567890',
        name: 'Produto da NF',
        ncm: '12345678',
        quantity: 10,
        unitCost: 5.5,
      }),
    ]);
  });

  it('rejects files that are not NF-e documents', () => {
    expect(() => parseNfeXml('<html><body>nota</body></html>')).toThrow(/valid NF-e XML/);
  });
});
