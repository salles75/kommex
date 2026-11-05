import forge from 'node-forge';

export type SignatureKind = 'A1' | 'A2' | 'A3' | 'A4';
export type CertificateKeyMode = 'FILE' | 'HARDWARE';

const SIGNATURE_ARC: Record<string, SignatureKind> = {
  '1': 'A1',
  '2': 'A2',
  '3': 'A3',
  '4': 'A4',
};

const SECRECY_ARC = new Set(['101', '102', '103', '104']);

export function icpSignatureKind(policyOids: readonly string[]): SignatureKind | 'SECRECY' | null {
  let secrecy = false;
  for (const oid of policyOids) {
    const arc = /^2\.16\.76\.1\.2\.(\d+)\.\d+$/.exec(oid)?.[1];
    if (!arc) continue;
    const signature = SIGNATURE_ARC[arc];
    if (signature) return signature;
    if (SECRECY_ARC.has(arc)) secrecy = true;
  }
  return secrecy ? 'SECRECY' : null;
}

export function hardwareCertificateMessage(kind: string): string {
  if (kind === 'A2') {
    return 'O certificado A2 está no cartão ou token, sem a chave no arquivo. O servidor não assina a nota.';
  }
  return `O certificado ${kind} guarda a chave no token ou no cartão. O servidor não assina a nota.`;
}

export type InspectedCertificate = {
  kind: SignatureKind;
  keyMode: CertificateKeyMode;
  subject: string;
  notAfter: Date;
  password: string;
};

export function inspectCertificate(contentBase64: string, password: string): InspectedCertificate {
  const material = readMaterial(contentBase64, password);
  const identified = icpSignatureKind(policyOids(material.certificate));
  if (identified === 'SECRECY') {
    throw new Error('Este certificado é de sigilo, não de assinatura. Use um A1, A2 ou A3.');
  }
  if (!identified) {
    throw new Error('Não foi possível identificar o tipo na política ICP-Brasil. O certificado precisa ser A1, A2 ou A3.');
  }
  if ((identified === 'A3' || identified === 'A4') && material.hasPrivateKey) {
    throw new Error(
      `O certificado ${identified} guarda a chave no token ou no cartão. Envie só o certificado público (.cer ou .crt), sem a chave privada.`,
    );
  }
  if (identified === 'A1' && !material.hasPrivateKey) {
    throw new Error('O certificado A1 precisa do arquivo com a chave privada (.pfx ou .p12) e da senha.');
  }
  const keyMode: CertificateKeyMode =
    identified === 'A1' || (identified === 'A2' && material.hasPrivateKey) ? 'FILE' : 'HARDWARE';
  return {
    kind: identified,
    keyMode,
    subject: material.certificate.subject.getField('CN')?.value ?? 'Certificado',
    notAfter: material.certificate.validity.notAfter,
    password: keyMode === 'FILE' ? password : '',
  };
}

function policyOids(certificate: forge.pki.Certificate): string[] {
  const extension = (certificate.extensions as Array<{ id?: string; value?: unknown }>).find(
    (item) => item.id === '2.5.29.32',
  );
  if (!extension || typeof extension.value !== 'string') return [];
  const oids: string[] = [];
  collectOids(forge.asn1.fromDer(extension.value), oids);
  return oids;
}

function collectOids(node: forge.asn1.Asn1, oids: string[]): void {
  if (node.type === forge.asn1.Type.OID && typeof node.value === 'string') {
    oids.push(forge.asn1.derToOid(node.value));
  }
  if (Array.isArray(node.value)) {
    for (const child of node.value) collectOids(child, oids);
  }
}

function readMaterial(
  contentBase64: string,
  password: string,
): { certificate: forge.pki.Certificate; hasPrivateKey: boolean } {
  const bytes = forge.util.decode64(contentBase64.replace(/\s/g, ''));
  let text = '';
  try {
    text = forge.util.decodeUtf8(bytes);
  } catch {
    text = '';
  }
  if (text.includes('BEGIN CERTIFICATE')) {
    return { certificate: forge.pki.certificateFromPem(text), hasPrivateKey: false };
  }
  try {
    const asn1 = forge.asn1.fromDer(bytes);
    const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
    const keyOid = forge.pki.oids.pkcs8ShroudedKeyBag;
    const plainKeyOid = forge.pki.oids.keyBag;
    const certOid = forge.pki.oids.certBag;
    const keyBag = keyOid ? p12.getBags({ bagType: keyOid })[keyOid]?.[0] : undefined;
    const plainKey = plainKeyOid ? p12.getBags({ bagType: plainKeyOid })[plainKeyOid]?.[0] : undefined;
    const certBag = certOid ? p12.getBags({ bagType: certOid })[certOid]?.[0] : undefined;
    if (!certBag?.cert) throw new Error('Arquivo sem certificado.');
    return { certificate: certBag.cert, hasPrivateKey: Boolean(keyBag?.key || plainKey?.key) };
  } catch (error) {
    if (error instanceof Error && error.message === 'Arquivo sem certificado.') throw error;
    try {
      const certificate = forge.pki.certificateFromAsn1(forge.asn1.fromDer(bytes));
      return { certificate, hasPrivateKey: false };
    } catch {
      throw new Error('Não foi possível abrir o certificado. Confira o arquivo e a senha.');
    }
  }
}
