import {
  locationCanAccept,
  occupiedByOthers,
  occupiedQuantity,
  remainingCapacity,
} from './occupancy';

describe('location occupancy', () => {
  it('allows other products on a shared empty or partially used shelf', () => {
    expect(
      locationCanAccept({
        occupancyMode: 'SHARED',
        occupants: [{ productId: 'rice', quantity: 4 }],
        productId: 'beans',
        quantityToPlace: 2,
      }).ok,
    ).toBe(true);
  });

  it('keeps exclusive bins for one product until they are empty', () => {
    expect(
      locationCanAccept({
        occupancyMode: 'EXCLUSIVE',
        occupants: [{ productId: 'rice', quantity: 4 }],
        productId: 'beans',
        quantityToPlace: 1,
      }).ok,
    ).toBe(false);
    expect(
      locationCanAccept({
        occupancyMode: 'EXCLUSIVE',
        occupants: [],
        productId: 'beans',
        quantityToPlace: 3,
      }).ok,
    ).toBe(true);
    expect(
      locationCanAccept({
        occupancyMode: 'EXCLUSIVE',
        occupants: [{ productId: 'rice', quantity: 4 }],
        productId: 'rice',
        quantityToPlace: 6,
      }).ok,
    ).toBe(true);
  });

  it('blocks mixed storage when the optional capacity would be exceeded', () => {
    expect(
      locationCanAccept({
        occupancyMode: 'SHARED',
        capacityQuantity: 5,
        occupants: [{ productId: 'rice', quantity: 4 }],
        productId: 'beans',
        quantityToPlace: 2,
      }).ok,
    ).toBe(false);
    expect(
      locationCanAccept({
        occupancyMode: 'SHARED',
        capacityQuantity: 5,
        occupants: [{ productId: 'rice', quantity: 4 }],
        productId: 'beans',
        quantityToPlace: 1,
      }).ok,
    ).toBe(true);
  });

  it('computes remaining space without counting the product already at home', () => {
    expect(remainingCapacity(10, [{ productId: 'rice', quantity: 4 }], 'rice')).toBe(10);
    expect(occupiedQuantity(occupiedByOthers([{ productId: 'rice', quantity: 4 }], 'beans'))).toBe(
      4,
    );
  });
});
