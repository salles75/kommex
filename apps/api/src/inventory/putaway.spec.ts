import { suggestPutawayLocation, suggestStorageType } from './putaway';

describe('putaway suggestions', () => {
  it('classifies storage type by sales velocity', () => {
    expect(suggestStorageType(2)).toBe('PICKING');
    expect(suggestStorageType(0.2)).toBe('GENERAL');
    expect(suggestStorageType(0)).toBe('BULK');
  });

  it('prefers the product home location when it is active', () => {
    const suggestion = suggestPutawayLocation({
      locations: [
        { id: 'a', storageType: 'PICKING', isDefault: true, active: true },
        { id: 'b', storageType: 'BULK', isDefault: false, active: true },
      ],
      preferredLocationId: 'b',
      averageDailySales: 5,
    });
    expect(suggestion.location?.id).toBe('b');
    expect(suggestion.reason).toContain('preferido');
  });

  it('falls back to the warehouse default when the type is unavailable', () => {
    const suggestion = suggestPutawayLocation({
      locations: [
        { id: 'geral', storageType: 'GENERAL', isDefault: true, active: true },
        { id: 'cold', storageType: 'COLD', isDefault: false, active: false },
      ],
      preferredStorageType: 'COLD',
    });
    expect(suggestion.location?.id).toBe('geral');
  });

  it('skips an exclusive bin occupied by another product and uses an empty one', () => {
    const suggestion = suggestPutawayLocation({
      locations: [
        {
          id: 'full',
          storageType: 'PICKING',
          isDefault: true,
          active: true,
          occupancyMode: 'EXCLUSIVE',
          occupants: [{ productId: 'rice', quantity: 8 }],
        },
        {
          id: 'empty',
          storageType: 'PICKING',
          isDefault: false,
          active: true,
          occupancyMode: 'EXCLUSIVE',
          occupants: [],
        },
      ],
      productId: 'beans',
      quantityToPlace: 2,
      averageDailySales: 3,
    });
    expect(suggestion.location?.id).toBe('empty');
  });

  it('mixes products on a shared shelf while capacity remains', () => {
    const suggestion = suggestPutawayLocation({
      locations: [
        {
          id: 'shelf',
          storageType: 'GENERAL',
          isDefault: true,
          active: true,
          occupancyMode: 'SHARED',
          capacityQuantity: 10,
          occupants: [{ productId: 'rice', quantity: 6 }],
        },
      ],
      productId: 'beans',
      quantityToPlace: 3,
    });
    expect(suggestion.location?.id).toBe('shelf');
  });
});
