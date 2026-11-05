import forge from 'node-forge';

import { icpSignatureKind, inspectCertificate } from './certificate-kind';

describe('ICP-Brasil certificate policy', () => {
  it('reads the signature type from the policy arc assigned by ITI', () => {
    expect(icpSignatureKind(['2.16.76.1.2.1.16'])).toBe('A1');
    expect(icpSignatureKind(['2.16.76.1.2.2.7'])).toBe('A2');
    expect(icpSignatureKind(['2.16.76.1.2.3.4'])).toBe('A3');
    expect(icpSignatureKind(['2.16.76.1.2.4.1'])).toBe('A4');
    expect(icpSignatureKind(['2.16.76.1.2.101.1'])).toBe('SECRECY');
    expect(icpSignatureKind(['2.16.76.1.2.1'])).toBeNull();
    expect(icpSignatureKind(['2.16.76.1.2.10.1'])).toBeNull();
  });

  it('keeps an A1 private key for server signing and refuses an A3 private key', () => {
    const a1 = packaged('2.16.76.1.2.1.16', true);
    expect(inspectCertificate(a1.pfx, a1.password)).toMatchObject({ kind: 'A1', keyMode: 'FILE' });

    const a2 = packaged('2.16.76.1.2.2.3', true);
    expect(inspectCertificate(a2.pfx, a2.password)).toMatchObject({ kind: 'A2', keyMode: 'FILE' });

    const a3 = packaged('2.16.76.1.2.3.1', true);
    expect(() => inspectCertificate(a3.pfx, a3.password)).toThrow(/A3/);

    const a2Public = packaged('2.16.76.1.2.2.3', false);
    expect(inspectCertificate(a2Public.pfx, '')).toMatchObject({ kind: 'A2', keyMode: 'HARDWARE' });

    const a3Public = packaged('2.16.76.1.2.3.1', false);
    expect(inspectCertificate(a3Public.pfx, '')).toMatchObject({ kind: 'A3', keyMode: 'HARDWARE' });
  });
});

function policiesExtension(policy: string): { id: string; critical: boolean; value: forge.asn1.Asn1 } {
  const policyInfo = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, [
    forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.OID,
      false,
      forge.asn1.oidToDer(policy).getBytes(),
    ),
  ]);
  return {
    id: '2.5.29.32',
    critical: false,
    value: forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, [policyInfo]),
  };
}

function packaged(policy: string, withKey: boolean): { pfx: string; password: string } {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = keys.publicKey;
  certificate.serialNumber = '01';
  certificate.validity.notBefore = new Date();
  certificate.validity.notAfter = new Date(Date.now() + 86_400_000);
  const subject = [{ name: 'commonName', value: 'Empresa Teste' }];
  certificate.setSubject(subject);
  certificate.setIssuer(subject);
  certificate.setExtensions([policiesExtension(policy)]);
  certificate.sign(keys.privateKey, forge.md.sha256.create());
  if (!withKey) {
    return { pfx: forge.util.encode64(forge.pki.certificateToPem(certificate)), password: '' };
  }
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [certificate], 'senha-teste');
  return { pfx: forge.util.encode64(forge.asn1.toDer(p12).getBytes()), password: 'senha-teste' };
}
