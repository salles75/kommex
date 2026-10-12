import type { CreatePurchaseOrderPayload } from '@/lib/types';
import { parseLocalizedDecimal } from './form-utils';

export interface PurchaseDraftItem {
  productId: string;
  quantity: string;
  unitCost: string;
  lotCode?: string;
  expiresOn?: string;
}

export function hasDuplicateProducts(items: PurchaseDraftItem[]): boolean {
  const selected = items.map((item) => item.productId).filter(Boolean);
  return new Set(selected).size !== selected.length;
}

export function calculatePurchaseEstimate(items: PurchaseDraftItem[]): number {
  return items.reduce((total, item) => {
    const quantity = parseDecimal(item.quantity);
    const unitCost = parseDecimal(item.unitCost);
    return total + (quantity ?? 0) * (unitCost ?? 0);
  }, 0);
}

export function buildPurchaseOrderPayload(input: {
  supplierId: string;
  warehouseId: string;
  idempotencyKey: string;
  notes: string;
  items: PurchaseDraftItem[];
}): CreatePurchaseOrderPayload {
  const supplierId = input.supplierId.trim();
  const warehouseId = input.warehouseId.trim();
  const idempotencyKey = input.idempotencyKey.trim();
  const notes = input.notes.trim();

  if (!supplierId) throw new Error('Selecione um fornecedor ativo.');
  if (!warehouseId) throw new Error('Selecione um depósito.');
  if (!idempotencyKey) throw new Error('Não foi possível identificar esta operação.');
  if (!input.items.length) throw new Error('Adicione ao menos um produto.');
  if (hasDuplicateProducts(input.items)) throw new Error('O mesmo produto não pode ser repetido.');

  const items = input.items.map((item) => {
    const productId = item.productId.trim();
    const quantity = parseDecimal(item.quantity);
    const unitCost = parseDecimal(item.unitCost);
    if (!productId) throw new Error('Selecione todos os produtos.');
    if (quantity === null || quantity <= 0)
      throw new Error('Informe quantidades maiores que zero.');
    if (unitCost === null || unitCost < 0) throw new Error('Informe custos unitários válidos.');
    const lotCode = item.lotCode?.trim();
    const expiresOn = item.expiresOn?.trim();
    return {
      productId,
      quantity,
      unitCost,
      ...(lotCode ? { lotCode } : {}),
      ...(expiresOn ? { expiresOn } : {}),
    };
  });

  return {
    supplierId,
    warehouseId,
    idempotencyKey,
    ...(notes ? { notes } : {}),
    items,
  };
}

function parseDecimal(value: string): number | null {
  return parseLocalizedDecimal(value) ?? null;
}
