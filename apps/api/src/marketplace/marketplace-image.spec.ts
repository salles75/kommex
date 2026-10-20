import { assertPublicImageUrl, decodeListingJpeg } from './marketplace-image';

describe('listing image', () => {
  it('aceita um JPEG pequeno e recusa o que não é foto', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), Buffer.alloc(64, 1)]);
    expect(decodeListingJpeg(jpeg.toString('base64'))).toHaveLength(jpeg.length);
    expect(() => decodeListingJpeg(Buffer.from('não é foto').toString('base64'))).toThrow(/JPG/);
  });

  it('recusa link local', async () => {
    await expect(assertPublicImageUrl('https://127.0.0.1/foto.jpg')).rejects.toThrow(/não é público/);
    await expect(assertPublicImageUrl('http://exemplo.com/foto.jpg')).rejects.toThrow(/https/);
  });
});
