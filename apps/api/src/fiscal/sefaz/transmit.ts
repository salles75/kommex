import https from 'node:https';

import { sefazUrl, type SefazService } from './endpoints';

export type SefazAnswer = {
  authorized: boolean;
  canceled: boolean;
  protocol: string | null;
  reason: string;
  code: string | null;
};

function tag(xml: string, name: string): string | null {
  const match = xml.match(new RegExp(`<(?:[\\w.-]+:)?${name}>([^<]*)</(?:[\\w.-]+:)?${name}>`));
  return match?.[1]?.trim() ?? null;
}

function protocolBlock(xml: string): string {
  const match = xml.match(/<(?:[\w.-]+:)?infProt[\s\S]*<\/(?:[\w.-]+:)?infProt>/);
  return match?.[0] ?? xml;
}

export function readSefazAnswer(xml: string, expected: 'authorize' | 'cancel'): SefazAnswer {
  const block = protocolBlock(xml);
  const code = tag(block, 'cStat');
  const reason = tag(block, 'xMotivo') ?? 'A SEFAZ não devolveu o motivo';
  const protocol = tag(block, 'nProt');
  const authorized = expected === 'authorize' && (code === '100' || code === '150');
  const canceled = expected === 'cancel' && (code === '135' || code === '155' || code === '101');
  return { authorized, canceled, protocol, reason, code };
}

function soap(service: SefazService, body: string): { xml: string; action: string } {
  const namespace =
    service === 'authorization'
      ? 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4'
      : service === 'return'
        ? 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRetAutorizacao4'
        : 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4';
  const operation =
    service === 'authorization' ? 'nfeAutorizacaoLote' : service === 'return' ? 'nfeRetAutorizacaoLote' : 'nfeRecepcaoEvento';
  return {
    action: `${namespace}/${operation}`,
    xml: `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><${operation} xmlns="${namespace}"><nfeDadosMsg>${body}</nfeDadosMsg></${operation}></soap12:Body></soap12:Envelope>`,
  };
}

export function postSefaz(input: {
  url: string;
  xml: string;
  action: string;
  pfx: Buffer;
  password: string;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(input.xml, 'utf8');
    const request = https.request(
      input.url,
      {
        method: 'POST',
        pfx: input.pfx,
        passphrase: input.password,
        minVersion: 'TLSv1.2',
        headers: {
          'Content-Type': `application/soap+xml; charset=utf-8; action="${input.action}"`,
          SOAPAction: `"${input.action}"`,
          'Content-Length': body.length,
        },
        timeout: 30_000,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      },
    );
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('A SEFAZ não respondeu a tempo')));
    request.write(body);
    request.end();
  });
}

export async function authorizeNote(input: {
  state: string;
  model: '55' | '65';
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  signedNfe: string;
  pfx: Buffer;
  password: string;
  post?: typeof postSefaz;
}): Promise<SefazAnswer> {
  const post = input.post ?? postSefaz;
  const lot = String(Date.now()).slice(-15);
  const envi = `<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><idLote>${lot}</idLote><indSinc>1</indSinc>${input.signedNfe.replace(/^<\?xml[^>]*>/, '')}</enviNFe>`;
  const authorization = soap('authorization', envi);
  const response = await post({
    url: sefazUrl(input.state, input.model, input.environment, 'authorization'),
    xml: authorization.xml,
    action: authorization.action,
    pfx: input.pfx,
    password: input.password,
  });
  const answer = readSefazAnswer(response, 'authorize');
  if (answer.code !== '103' || !tag(response, 'nRec')) return answer;
  const receipt = tag(response, 'nRec');
  const query = `<consReciNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>${input.environment === 'PRODUCTION' ? '1' : '2'}</tpAmb><nRec>${receipt}</nRec></consReciNFe>`;
  const returnedCall = soap('return', query);
  const returned = await post({
    url: sefazUrl(input.state, input.model, input.environment, 'return'),
    xml: returnedCall.xml,
    action: returnedCall.action,
    pfx: input.pfx,
    password: input.password,
  });
  return readSefazAnswer(returned, 'authorize');
}

export function cancelEventXml(input: {
  accessKey: string;
  protocol: string;
  cnpj: string;
  stateCode: string;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  sequence?: string;
  emittedAt: string;
}): string {
  const tpAmb = input.environment === 'PRODUCTION' ? '1' : '2';
  const sequence = input.sequence ?? '1';
  const id = `ID110111${input.accessKey}${sequence.padStart(2, '0')}`;
  return `<evento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><infEvento xmlns="http://www.portalfiscal.inf.br/nfe" Id="${id}"><cOrgao>${input.stateCode}</cOrgao><tpAmb>${tpAmb}</tpAmb><CNPJ>${input.cnpj}</CNPJ><chNFe>${input.accessKey}</chNFe><dhEvento>${input.emittedAt}</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>${Number(sequence)}</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Cancelamento</descEvento><nProt>${input.protocol}</nProt><xJust>Cancelamento solicitado pelo emitente no Kommex.</xJust></detEvento></infEvento></evento>`;
}

export function correctionEventXml(input: {
  accessKey: string;
  cnpj: string;
  stateCode: string;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  sequence: string;
  text: string;
  emittedAt: string;
}): string {
  const tpAmb = input.environment === 'PRODUCTION' ? '1' : '2';
  const sequence = input.sequence.padStart(2, '0');
  const id = `ID110110${input.accessKey}${sequence}`;
  const text = input.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<evento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><infEvento xmlns="http://www.portalfiscal.inf.br/nfe" Id="${id}"><cOrgao>${input.stateCode}</cOrgao><tpAmb>${tpAmb}</tpAmb><CNPJ>${input.cnpj}</CNPJ><chNFe>${input.accessKey}</chNFe><dhEvento>${input.emittedAt}</dhEvento><tpEvento>110110</tpEvento><nSeqEvento>${Number(sequence)}</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Carta de Correcao</descEvento><xCorrecao>${text}</xCorrecao><xCondUso>A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.</xCondUso></detEvento></infEvento></evento>`;
}

export async function cancelNote(input: {
  state: string;
  model: '55' | '65';
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  eventXml: string;
  pfx: Buffer;
  password: string;
  post?: typeof postSefaz;
}): Promise<SefazAnswer> {
  const post = input.post ?? postSefaz;
  const body = `<envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><idLote>${String(Date.now()).slice(-15)}</idLote>${input.eventXml}</envEvento>`;
  const event = soap('event', body);
  const response = await post({
    url: sefazUrl(input.state, input.model, input.environment, 'event'),
    xml: event.xml,
    action: event.action,
    pfx: input.pfx,
    password: input.password,
  });
  return readSefazAnswer(response, 'cancel');
}
