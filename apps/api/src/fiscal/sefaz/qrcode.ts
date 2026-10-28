import { createHash } from 'node:crypto';

import { qrCodeUrl } from './endpoints';

export function nfceQrCode(input: {
  state: string;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  accessKey: string;
  cscId: string;
  cscToken: string;
}): string {
  const tpAmb = input.environment === 'PRODUCTION' ? '1' : '2';
  const cscId = String(Number(input.cscId));
  const payload = `${input.accessKey}|2|${tpAmb}|${cscId}${input.cscToken}`;
  const hash = createHash('sha1').update(payload, 'utf8').digest('hex');
  return `${qrCodeUrl(input.state, input.environment)}?p=${input.accessKey}|2|${tpAmb}|${cscId}|${hash}`;
}
