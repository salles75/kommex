export type SefazService = 'authorization' | 'return' | 'event';

type Pair = { production: string; homologation: string };

const SVRS_NFE: Pair = {
  production: 'https://nfe.svrs.rs.gov.br/ws',
  homologation: 'https://nfe-homologacao.svrs.rs.gov.br/ws',
};
const SVRS_NFCE: Pair = {
  production: 'https://nfce.svrs.rs.gov.br/ws',
  homologation: 'https://nfce-homologacao.svrs.rs.gov.br/ws',
};

const SVRS_NFE_STATES = new Set([
  'AC', 'AL', 'AP', 'CE', 'DF', 'ES', 'PA', 'PB', 'PI', 'RJ', 'RN', 'RO', 'RR', 'SC', 'SE', 'TO',
]);
const OWN_NFCE = new Set(['AM', 'GO', 'MS', 'MT', 'PR', 'RS', 'SP']);

const NFE_OWN: Record<string, Pair> = {
  AM: {
    production: 'https://nfe.sefaz.am.gov.br/services2/services',
    homologation: 'https://homnfe.sefaz.am.gov.br/services2/services',
  },
  BA: {
    production: 'https://nfe.sefaz.ba.gov.br/webservices',
    homologation: 'https://hnfe.sefaz.ba.gov.br/webservices',
  },
  GO: {
    production: 'https://nfe.sefaz.go.gov.br/nfe/services',
    homologation: 'https://homolog.sefaz.go.gov.br/nfe/services',
  },
  MA: {
    production: 'https://www.sefazvirtual.fazenda.gov.br',
    homologation: 'https://hom.sefazvirtual.fazenda.gov.br',
  },
  MG: {
    production: 'https://nfe.fazenda.mg.gov.br/nfe2/services',
    homologation: 'https://hnfe.fazenda.mg.gov.br/nfe2/services',
  },
  MS: {
    production: 'https://nfe.sefaz.ms.gov.br/ws',
    homologation: 'https://hom.nfe.sefaz.ms.gov.br/ws',
  },
  MT: {
    production: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services',
    homologation: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services',
  },
  PE: {
    production: 'https://nfe.sefaz.pe.gov.br/nfe-service/services',
    homologation: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services',
  },
  PR: {
    production: 'https://nfe.sefa.pr.gov.br/nfe',
    homologation: 'https://homologacao.nfe.sefa.pr.gov.br/nfe',
  },
  RS: {
    production: 'https://nfe.sefazrs.rs.gov.br/ws',
    homologation: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws',
  },
  SP: {
    production: 'https://nfe.fazenda.sp.gov.br/ws',
    homologation: 'https://homologacao.nfe.fazenda.sp.gov.br/ws',
  },
};

const NFCE_OWN: Record<string, Pair> = {
  SP: {
    production: 'https://nfce.fazenda.sp.gov.br/ws',
    homologation: 'https://homologacao.nfce.fazenda.sp.gov.br/ws',
  },
  RS: {
    production: 'https://nfce.sefazrs.rs.gov.br/ws',
    homologation: 'https://nfce-homologacao.sefazrs.rs.gov.br/ws',
  },
  PR: {
    production: 'https://nfce.sefa.pr.gov.br/nfce',
    homologation: 'https://homologacao.nfce.sefa.pr.gov.br/nfce',
  },
  AM: {
    production: 'https://nfce.sefaz.am.gov.br/nfce-services/services',
    homologation: 'https://homnfce.sefaz.am.gov.br/nfce-services/services',
  },
  GO: {
    production: 'https://nfe.sefaz.go.gov.br/nfe/services',
    homologation: 'https://homolog.sefaz.go.gov.br/nfe/services',
  },
  MS: {
    production: 'https://nfce.sefaz.ms.gov.br/ws',
    homologation: 'https://hom.nfce.sefaz.ms.gov.br/ws',
  },
  MT: {
    production: 'https://nfce.sefaz.mt.gov.br/nfcews/services',
    homologation: 'https://homologacao.sefaz.mt.gov.br/nfcews/services',
  },
};

const SERVICE_FILE: Record<SefazService, string> = {
  authorization: 'NFeAutorizacao4',
  return: 'NFeRetAutorizacao4',
  event: 'NFeRecepcaoEvento4',
};

function host(state: string, model: '55' | '65', environment: 'PRODUCTION' | 'HOMOLOGATION'): string {
  const uf = state.toUpperCase();
  if (model === '65') {
    const own = OWN_NFCE.has(uf) ? NFCE_OWN[uf] : SVRS_NFCE;
    if (!own) throw new Error(`NFC-e sem autorizadora para ${uf}`);
    return environment === 'PRODUCTION' ? own.production : own.homologation;
  }
  const own = NFE_OWN[uf] ?? (SVRS_NFE_STATES.has(uf) ? SVRS_NFE : null);
  if (!own) throw new Error(`NF-e sem autorizadora para ${uf}`);
  return environment === 'PRODUCTION' ? own.production : own.homologation;
}

export function sefazUrl(
  state: string,
  model: '55' | '65',
  environment: 'PRODUCTION' | 'HOMOLOGATION',
  service: SefazService,
): string {
  const base = host(state, model, environment).replace(/\/$/, '');
  const file = SERVICE_FILE[service];
  if (base.includes('svrs.rs.gov.br') || base.includes('sefazrs.rs.gov.br')) {
    const folder =
      service === 'authorization'
        ? 'NfeAutorizacao'
        : service === 'return'
          ? 'NfeRetAutorizacao'
          : 'recepcaoevento';
    const name = service === 'event' ? 'recepcaoevento4' : file;
    return `${base}/${folder}/${name}.asmx`;
  }
  if (base.includes('sefa.pr.gov.br')) return `${base}/${file}`;
  if (base.endsWith('/ws') && (base.includes('fazenda.sp.gov.br') || base.includes('sefaz.ms.gov.br'))) {
    return `${base}/${file}.asmx`;
  }
  return `${base}/${file}`;
}

const QR: Record<string, Pair> = {
  SP: {
    production: 'https://www.nfce.fazenda.sp.gov.br/qrcode',
    homologation: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
  },
  RS: {
    production: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
    homologation: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
  },
  PR: {
    production: 'http://www.fazenda.pr.gov.br/nfce/qrcode',
    homologation: 'http://www.fazenda.pr.gov.br/nfce/qrcode',
  },
  AM: {
    production: 'https://sistemas.sefaz.am.gov.br/nfceweb/consultarNFCe.jsp',
    homologation: 'https://homnfce.sefaz.am.gov.br/nfceweb/consultarNFCe.jsp',
  },
  GO: {
    production: 'https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
    homologation: 'https://homolog.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
  },
  MS: {
    production: 'https://www.dfe.ms.gov.br/nfce/qrcode',
    homologation: 'https://www.dfe.ms.gov.br/nfce/qrcode',
  },
  MT: {
    production: 'https://www.sefaz.mt.gov.br/nfce/consultanfce',
    homologation: 'https://homologacao.sefaz.mt.gov.br/nfce/consultanfce',
  },
  SVRS: {
    production: 'https://nfce.svrs.rs.gov.br/ws/consulta/qrcode.aspx',
    homologation: 'https://nfce-homologacao.svrs.rs.gov.br/ws/consulta/qrcode.aspx',
  },
};

export function qrCodeUrl(state: string, environment: 'PRODUCTION' | 'HOMOLOGATION'): string {
  const uf = state.toUpperCase();
  const pair = QR[uf] ?? (OWN_NFCE.has(uf) ? null : QR.SVRS);
  if (!pair) throw new Error(`QR Code da NFC-e não publicado para ${uf}`);
  return environment === 'PRODUCTION' ? pair.production : pair.homologation;
}
