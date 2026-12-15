import { createHash, createVerify } from 'node:crypto';

import forge from 'node-forge';

import { accessKeyCheckDigit, buildAccessKey, emissionStamp } from './access-key';
import { realFiscalGaps } from './prepare';
import { nfceQrCode } from './qrcode';
import { openCertificate, signInfNFe } from './sign';
import { authorizeNote, readSefazAnswer } from './transmit';
import { renderInfNFe, type FiscalNoteInput } from './xml';

function testCertificate(): { pfx: string; password: string } {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = keys.publicKey;
  certificate.serialNumber = '01';
  certificate.validity.notBefore = new Date();
  certificate.validity.notAfter = new Date(Date.now() + 86_400_000);
  const subject = [{ name: 'commonName', value: 'Kommex Teste' }];
  certificate.setSubject(subject);
  certificate.setIssuer(subject);
  certificate.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [certificate], 'senha-teste');
  return { pfx: forge.util.encode64(forge.asn1.toDer(p12).getBytes()), password: 'senha-teste' };
}

describe('access key', () => {
  it('uses the mod-11 digit from the 43-digit base', () => {
    const key = buildAccessKey({
      state: 'SP',
      yearMonth: '2610',
      cnpj: '99999999000191',
      model: '55',
      series: '1',
      number: 1,
      numericCode: '12345678',
    });
    expect(key).toHaveLength(44);
    expect(key.startsWith('3526109999999900019155001000000001112345678')).toBe(true);
    expect(key.endsWith(accessKeyCheckDigit(key.slice(0, 43)))).toBe(true);
  });

  it('stamps the UF clock used in the access key month', () => {
    const stamp = emissionStamp('SP', new Date('2026-10-27T02:30:00.000Z'));
    expect(stamp).toEqual({ emittedAt: '2026-10-26T23:30:00-03:00', yearMonth: '2610' });
  });
});

describe('NFC-e QR', () => {
  it('hashes the access key, environment and CSC without a pipe before the token', () => {
    const accessKey = `${'1'.repeat(43)}0`;
    const expected = createHash('sha1').update(`${accessKey}|2|2|1TOKEN`, 'utf8').digest('hex');
    expect(nfceQrCode({
      state: 'SP',
      environment: 'HOMOLOGATION',
      accessKey,
      cscId: '000001',
      cscToken: 'TOKEN',
    })).toContain(`|1|${expected}`);
  });
});

describe('real fiscal gaps', () => {
  it('lists the company and item fields a signed note cannot invent', () => {
    expect(
      realFiscalGaps({
        kind: 'NFE',
        crt: null,
        issuerDocument: null,
        issuerName: null,
        stateRegistration: null,
        street: null,
        number: null,
        district: null,
        city: null,
        cityCode: null,
        state: null,
        zipCode: null,
        cscId: null,
        cscToken: null,
        customer: null,
        lines: [{ name: 'Item', ncm: null, cfop: null, pisCst: null, cofinsCst: null }],
      }),
    ).toEqual(
      expect.arrayContaining(['CNPJ', 'CRT', 'código IBGE do município', 'CPF ou CNPJ do cliente', 'NCM do item 1']),
    );
  });
});

describe('SEFAZ answer', () => {
  it('authorizes only cStat 100 or 150 and cancels only 135, 155 or 101', () => {
    const xml = '<retEnviNFe><cStat>104</cStat><protNFe><infProt><cStat>100</cStat><xMotivo>Autorizado</xMotivo><nProt>135</nProt></infProt></protNFe></retEnviNFe>';
    expect(readSefazAnswer(xml, 'authorize')).toMatchObject({ authorized: true, protocol: '135', code: '100' });
    expect(readSefazAnswer('<infProt><cStat>215</cStat><xMotivo>Falha</xMotivo></infProt>', 'authorize').authorized).toBe(false);
    expect(readSefazAnswer('<infEvento><cStat>135</cStat><xMotivo>Cancelado</xMotivo><nProt>999</nProt></infEvento>', 'cancel').canceled).toBe(true);
  });
});

describe('signed XML', () => {
  const note = (): FiscalNoteInput => ({
    kind: 'NFCE',
    environment: 'HOMOLOGATION',
    accessKey: buildAccessKey({
      state: 'SP',
      yearMonth: '2610',
      cnpj: '99999999000191',
      model: '65',
      series: '1',
      number: 7,
      numericCode: '12345678',
    }),
    series: '1',
    number: 7,
    emittedAt: '2026-10-27T10:00:00-03:00',
    crt: '3',
    nature: 'Venda de mercadoria',
    issuer: {
      document: '99999999000191',
      name: 'Empresa Teste',
      stateRegistration: '123456789',
      street: 'Rua A',
      number: '10',
      district: 'Centro',
      city: 'Sao Paulo',
      cityCode: '3550308',
      state: 'SP',
      zipCode: '01001000',
      phone: null,
    },
    customer: null,
    interstate: false,
    lines: [
      {
        code: 'SKU',
        name: 'Item',
        ncm: '12345678',
        cfop: '5102',
        unit: 'UN',
        quantity: '1.0000',
        unitPrice: '10.00',
        lineTotal: '10.00',
        originCode: '0',
        icmsCst: '00',
        icmsCsosn: null,
        icmsRate: '18',
        pisCst: '01',
        pisRate: '1.65',
        cofinsCst: '01',
        cofinsRate: '7.6',
      },
    ],
    total: '10.00',
    cscId: '1',
    cscToken: 'TOKEN',
  });

  it('sums the line taxes into the totals', () => {
    const rendered = renderInfNFe(note());
    expect(rendered.icms).toBe('1.80');
    expect(rendered.pis).toBe('0.17');
    expect(rendered.cofins).toBe('0.76');
    expect(rendered.inf).toContain('<vICMS>1.80</vICMS>');
    expect(rendered.inf).toContain('NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL');
  });

  it('writes each sale tender into the NFC-e payment group', () => {
    const rendered = renderInfNFe({
      ...note(),
      total: '100.00',
      lines: [{ ...note().lines[0]!, lineTotal: '100.00', unitPrice: '100.00' }],
      payments: [
        { method: 'CASH', amount: '60.00' },
        { method: 'PIX', amount: '20.00' },
        { method: 'CARD', amount: '10.00' },
        { method: 'STORE_CREDIT', amount: '5.00' },
      ],
      change: '0',
    });
    expect(rendered.inf).toContain('<tPag>01</tPag><vPag>60.00</vPag>');
    expect(rendered.inf).toContain('<tPag>17</tPag><vPag>20.00</vPag>');
    expect(rendered.inf).toContain('<tPag>03</tPag><vPag>10.00</vPag><card><tpIntegra>2</tpIntegra></card>');
    expect(rendered.inf).toContain('<tPag>05</tPag><vPag>5.00</vPag>');
    expect(rendered.inf).toContain('<tPag>99</tPag><xPag>A prazo</xPag><vPag>5.00</vPag>');
    expect(rendered.inf).not.toContain('<vTroco>');
  });

  it('sends the cash tender and the change when the customer overpays', () => {
    const rendered = renderInfNFe({
      ...note(),
      payments: [{ method: 'CASH', amount: '20.00' }],
      change: '10.00',
    });
    expect(rendered.inf).toContain('<pag><detPag><tPag>01</tPag><vPag>20.00</vPag></detPag><vTroco>10.00</vTroco></pag>');
  });

  it('writes an unpaid sale as a prazo', () => {
    const rendered = renderInfNFe({ ...note(), payments: [], change: '0' });
    expect(rendered.inf).toContain('<tPag>99</tPag><xPag>A prazo</xPag><vPag>10.00</vPag>');
  });

  it('writes debit card as tPag 04', () => {
    const rendered = renderInfNFe({
      ...note(),
      payments: [{ method: 'DEBIT', amount: '10.00' }],
      change: '0',
    });
    expect(rendered.inf).toContain('<tPag>04</tPag><vPag>10.00</vPag><card><tpIntegra>2</tpIntegra></card>');
  });

  it('asks the SEFAZ with the authorization SOAP action', async () => {
    let action = '';
    const answer = await authorizeNote({
      state: 'SP',
      model: '55',
      environment: 'HOMOLOGATION',
      signedNfe: '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"></NFe>',
      pfx: Buffer.alloc(0),
      password: 'senha',
      post: async (input) => {
        action = input.action;
        return '<cStat>100</cStat><xMotivo>Autorizado</xMotivo><nProt>1</nProt>';
      },
    });
    expect(action).toBe('http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote');
    expect(answer.authorized).toBe(true);
  });

  it('signs the infNFe with the A1 key', () => {
    const { pfx, password } = testCertificate();
    const opened = openCertificate(pfx, password);
    const { inf } = renderInfNFe(note());
    const signature = signInfNFe(inf, opened.keyPem, opened.certificateBase64);
    const signedInfo = signature.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)?.[0] ?? '';
    const value = signature.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)?.[1] ?? '';
    expect(createVerify('RSA-SHA1').update(signedInfo).verify(opened.keyPem, value, 'base64')).toBe(true);
    expect(opened.subject).toBe('Kommex Teste');
  });
});
