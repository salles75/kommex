import type { InventoryStorageType, LocationOccupancyMode } from '@kommex/contracts';
import { locationCanAccept, remainingCapacity, type LocationOccupantSnapshot } from './occupancy';

export interface PutawayLocation {
  id: string;
  storageType: InventoryStorageType;
  isDefault: boolean;
  active: boolean;
  occupancyMode?: LocationOccupancyMode | null;
  capacityQuantity?: number | null;
  occupants?: LocationOccupantSnapshot[];
}

export function suggestStorageType(averageDailySales: number): InventoryStorageType {
  if (averageDailySales >= 1) {
    return 'PICKING';
  }
  if (averageDailySales > 0) {
    return 'GENERAL';
  }
  return 'BULK';
}

function accepts(location: PutawayLocation, productId: string, quantityToPlace: number): boolean {
  return locationCanAccept({
    occupancyMode: location.occupancyMode,
    capacityQuantity: location.capacityQuantity,
    occupants: location.occupants,
    productId,
    quantityToPlace,
  }).ok;
}

function rank(location: PutawayLocation, productId: string): number {
  const remaining = remainingCapacity(
    location.capacityQuantity ?? null,
    location.occupants,
    productId,
  );
  const alreadyHome = location.occupants?.some(
    (occupant) => occupant.productId === productId && occupant.quantity > 0,
  );
  return (
    (alreadyHome ? 1_000_000 : 0) +
    (location.isDefault ? 100 : 0) +
    (remaining == null ? 10_000 : remaining)
  );
}

export function suggestPutawayLocation(input: {
  locations: PutawayLocation[];
  preferredLocationId?: string | null;
  preferredStorageType?: InventoryStorageType | null;
  averageDailySales?: number;
  productId?: string;
  quantityToPlace?: number;
}): { location: PutawayLocation | null; storageType: InventoryStorageType; reason: string } {
  const productId = input.productId ?? '';
  const quantityToPlace = input.quantityToPlace ?? 0;
  const active = input.locations.filter(
    (location) => location.active && accepts(location, productId, quantityToPlace),
  );
  const velocityType = suggestStorageType(input.averageDailySales ?? 0);
  const storageType = input.preferredStorageType ?? velocityType;

  if (!active.length) {
    return {
      location: null,
      storageType,
      reason: input.locations.some((location) => location.active)
        ? 'Nenhum endereço com espaço ou prateleira livre para este item.'
        : 'Nenhuma localização cadastrada neste depósito.',
    };
  }

  const preferred = active.find((location) => location.id === input.preferredLocationId);
  if (preferred) {
    return {
      location: preferred,
      storageType: preferred.storageType,
      reason: 'Local preferido do produto.',
    };
  }

  const byType = active
    .filter((location) => location.storageType === storageType)
    .sort((left, right) => rank(right, productId) - rank(left, productId));
  const typed = byType[0];
  if (typed) {
    return {
      location: typed,
      storageType,
      reason: input.preferredStorageType
        ? `Tipo de estocagem preferido: ${storageType}.`
        : `Sugestão automática pelo giro: ${storageType}.`,
    };
  }

  const warehouseDefault =
    active.find((location) => location.isDefault) ??
    [...active].sort((left, right) => rank(right, productId) - rank(left, productId))[0]!;
  return {
    location: warehouseDefault,
    storageType: warehouseDefault.storageType,
    reason: warehouseDefault.isDefault
      ? 'Local padrão do depósito.'
      : 'Endereço com espaço disponível neste depósito.',
  };
}
