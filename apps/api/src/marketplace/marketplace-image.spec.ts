import { encode } from 'jpeg-js';

import { assertPublicImageUrl, decodeListingJpeg } from './marketplace-image';

describe('listing image', () => {
  it('regrava o JPEG e descarta o que vier depois da foto', () => {
    const jpeg = Buffer.from(
      encode({ data: Buffer.alloc(4 * 8 * 8, 255), width: 8, height: 8 }, 80).data,
    );
    const stuffed = Buffer.concat([jpeg, Buffer.from('payload-extra')]);
    const stored = decodeListingJpeg(stuffed.toString('base64'));
    expect(stored.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(stored.includes(Buffer.from('payload-extra'))).toBe(false);
    expect(() => decodeListingJpeg(Buffer.from('não é foto').toString('base64'))).toThrow(/JPG/);
  });

  it('recusa link local', async () => {
    await expect(assertPublicImageUrl('https://127.0.0.1/foto.jpg')).rejects.toThrow(/não é público/);
    await expect(assertPublicImageUrl('http://exemplo.com/foto.jpg')).rejects.toThrow(/https/);
  });
});
