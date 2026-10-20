import { describe, expect, it } from 'vitest';

import { isListingImage, listingImageSrc } from './listing-photo';

describe('listing photo', () => {
  it('aceita foto guardada e link https', () => {
    const id = 'media:6ba1065d-eb08-4790-bcc6-7392aa9a4266';
    expect(isListingImage(id)).toBe(true);
    expect(isListingImage('https://exemplo.com/foto.jpg')).toBe(true);
    expect(isListingImage('http://exemplo.com/foto.jpg')).toBe(false);
    expect(listingImageSrc(id)).toBe('/api/backend/marketplace/media/6ba1065d-eb08-4790-bcc6-7392aa9a4266');
  });
});
