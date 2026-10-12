import Decimal from 'decimal.js';
import { compareExpiry } from '../inventory/fefo';

function compareLocationCodes(left: string | null, right: string | null): number {
  if (left && right) return left.localeCompare(right, 'pt-BR', { numeric: true });
  if (left) return -1;
  if (right) return 1;
  return 0;
}

export interface PickRequest {
  productId: string;
  quantity: string;
  sku: string | null;
  ean: string | null;
  grossWeight: string | null;
  fallbackLocationId: string | null;
  fallbackLocationCode: string | null;
}

export interface PickSource {
  productId: string;
  locationId: string;
  locationCode: string;
  lotCode: string;
  expiresOn: string | null;
  quantity: string;
  receivedAt: Date;
}

export interface PickLine {
  productId: string;
  locationId: string | null;
  locationCode: string | null;
  lotCode: string;
  expiresOn: string | null;
  quantity: string;
  sku: string | null;
  ean: string | null;
  grossWeight: number | null;
}

export function allocatePickingLines(requested: PickRequest[], sources: PickSource[]): PickLine[] {
  const lines: PickLine[] = [];

  for (const item of requested) {
    let remaining = new Decimal(item.quantity);
    const pool = sources
      .filter((source) => source.productId === item.productId && new Decimal(source.quantity).greaterThan(0))
      .sort((left, right) => {
        const expiry = compareExpiry(left.expiresOn, right.expiresOn);
        if (expiry !== 0) return expiry;
        const received = left.receivedAt.getTime() - right.receivedAt.getTime();
        if (received !== 0) return received;
        return compareLocationCodes(left.locationCode, right.locationCode);
      });

    for (const source of pool) {
      if (remaining.lessThanOrEqualTo(0)) break;
      const take = Decimal.min(new Decimal(source.quantity), remaining);
      if (take.lessThanOrEqualTo(0)) continue;
      lines.push({
        productId: item.productId,
        locationId: source.locationId,
        locationCode: source.locationCode,
        lotCode: source.lotCode,
        expiresOn: source.expiresOn,
        quantity: take.toFixed(4),
        sku: item.sku,
        ean: item.ean,
        grossWeight: item.grossWeight == null ? null : Number(item.grossWeight),
      });
      remaining = remaining.minus(take);
    }

    if (remaining.greaterThan(0)) {
      lines.push({
        productId: item.productId,
        locationId: item.fallbackLocationId,
        locationCode: item.fallbackLocationCode,
        lotCode: '',
        expiresOn: null,
        quantity: remaining.toFixed(4),
        sku: item.sku,
        ean: item.ean,
        grossWeight: item.grossWeight == null ? null : Number(item.grossWeight),
      });
    }
  }

  return lines;
}
