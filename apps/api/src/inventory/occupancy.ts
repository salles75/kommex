import type { LocationOccupancyMode } from '@kommex/contracts';

export interface LocationOccupantSnapshot {
  productId: string;
  quantity: number;
  productName?: string;
  sku?: string | null;
}

export function occupantsWithStock(
  occupants: LocationOccupantSnapshot[] = [],
): LocationOccupantSnapshot[] {
  return occupants.filter((occupant) => occupant.quantity > 0);
}

export function occupiedQuantity(occupants: LocationOccupantSnapshot[] = []): number {
  return occupantsWithStock(occupants).reduce((sum, occupant) => sum + occupant.quantity, 0);
}

export function occupiedByOthers(
  occupants: LocationOccupantSnapshot[] = [],
  productId: string,
): LocationOccupantSnapshot[] {
  return occupantsWithStock(occupants).filter((occupant) => occupant.productId !== productId);
}

export function remainingCapacity(
  capacityQuantity: number | null | undefined,
  occupants: LocationOccupantSnapshot[] = [],
  productId: string,
): number | null {
  if (capacityQuantity == null) {
    return null;
  }
  return capacityQuantity - occupiedQuantity(occupiedByOthers(occupants, productId));
}

export function locationCanAccept(input: {
  occupancyMode?: LocationOccupancyMode | null;
  capacityQuantity?: number | null;
  occupants?: LocationOccupantSnapshot[];
  productId: string;
  quantityToPlace: number;
}): { ok: true } | { ok: false; reason: string } {
  const others = occupiedByOthers(input.occupants, input.productId);
  const mode = input.occupancyMode ?? 'SHARED';
  if (mode === 'EXCLUSIVE' && others.length > 0) {
    return {
      ok: false,
      reason:
        'Este endereço é exclusivo e já está ocupado por outro produto. Se a prateleira esvaziar, outro item pode ocupar.',
    };
  }
  const nextOccupied = occupiedQuantity(others) + Math.max(0, input.quantityToPlace);
  const capacity = input.capacityQuantity ?? null;
  if (capacity != null && nextOccupied > capacity) {
    return {
      ok: false,
      reason: `Este endereço não tem espaço suficiente (${nextOccupied} / ${capacity}).`,
    };
  }
  return { ok: true };
}
