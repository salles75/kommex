import { createHash, createSign } from 'node:crypto';

import forge from 'node-forge';

export type OpenCertificate = {
  keyPem: string;
  certificateBase64: string;
  subject: string;
  notAfter: Date;
};

export function openCertificate(pfxBase64: string, password: string): OpenCertificate {
  const der = forge.util.decode64(pfxBase64.replace(/\s/g, ''));
  const asn1 = forge.asn1.fromDer(der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, password);
  const keyOid = forge.pki.oids.pkcs8ShroudedKeyBag;
  const certOid = forge.pki.oids.certBag;
  if (!keyOid || !certOid) throw new Error('Certificado A1 sem tipo de chave');
  const keyBag = p12.getBags({ bagType: keyOid })[keyOid]?.[0];
  const certBag = p12.getBags({ bagType: certOid })[certOid]?.[0];
  if (!keyBag?.key || !certBag?.cert) throw new Error('Certificado A1 sem chave ou certificado');
  const certificate = forge.pki.certificateToPem(certBag.cert);
  return {
    keyPem: forge.pki.privateKeyToPem(keyBag.key),
    certificateBase64: certificate
      .replace('-----BEGIN CERTIFICATE-----', '')
      .replace('-----END CERTIFICATE-----', '')
      .replace(/\s/g, ''),
    subject: certBag.cert.subject.getField('CN')?.value ?? 'Certificado A1',
    notAfter: certBag.cert.validity.notAfter,
  };
}

export function signInfNFe(infNFe: string, keyPem: string, certificateBase64: string): string {
  const digest = createHash('sha1').update(infNFe, 'utf8').digest('base64');
  const id = infNFe.match(/Id="(NFe\d{44})"/)?.[1];
  if (!id) throw new Error('Nota sem identificador para assinatura');
  const signedInfo = `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod><SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod><Reference URI="#${id}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms><DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  const signature = createSign('RSA-SHA1').update(signedInfo).sign(keyPem, 'base64');
  return `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfo}<SignatureValue>${signature}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certificateBase64}</X509Certificate></X509Data></KeyInfo></Signature>`;
}
