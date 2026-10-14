import { HttpStatus } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import Decimal from 'decimal.js';

import { domainProblem } from '../common/http';
import { money, toDecimal } from '../common/numeric';

export function marketplaceTitle(name: string, max = 60): string {
  const title = name.trim().replace(/\s+/g, ' ');
  if (title.length < 20 || title.length > max) {
    throw domainProblem(
      'MARKETPLACE_TITLE',
      `O título do anúncio precisa ter entre 20 e ${max} caracteres.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return title;
}

export function marketplaceDescription(description: string | null | undefined): string {
  const text = (description ?? '').trim().replace(/\s+/g, ' ');
  if (text.length < 20) {
    throw domainProblem(
      'MARKETPLACE_DESCRIPTION',
      'A descrição do anúncio precisa ter pelo menos 20 caracteres.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return text.slice(0, 3000);
}

export function marketplacePrice(price: Decimal.Value): string {
  const value = money(price);
  if (value.lessThanOrEqualTo(0)) {
    throw domainProblem(
      'MARKETPLACE_PRICE',
      'O produto precisa de um preço maior que zero para o anúncio.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return value.toFixed(2);
}

export function marketplaceUnits(available: Decimal.Value): number {
  const units = toDecimal(available).floor();
  if (units.isNegative()) return 0;
  if (units.greaterThan(999_999)) return 999_999;
  return units.toNumber();
}

export function shopeeWeightKg(grossWeight: Decimal.Value | null | undefined): string {
  if (grossWeight == null || grossWeight === '') {
    throw domainProblem(
      'MARKETPLACE_WEIGHT',
      'Informe o peso bruto do produto, em quilos, antes de publicar na Shopee.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const weight = toDecimal(grossWeight);
  if (weight.lessThanOrEqualTo(0)) {
    throw domainProblem(
      'MARKETPLACE_WEIGHT',
      'Informe o peso bruto do produto, em quilos, antes de publicar na Shopee.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return weight.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
}

export function packageCentimeters(value: Decimal.Value): number {
  const cm = toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (cm.lessThan(1) || cm.greaterThan(999)) {
    throw domainProblem(
      'MARKETPLACE_PACKAGE',
      'As medidas da embalagem precisam estar entre 1 e 999 cm.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return cm.toNumber();
}

export function shopeeCategoryId(categoryId: string): number {
  if (!/^\d+$/.test(categoryId)) {
    throw domainProblem(
      'MARKETPLACE_CATEGORY',
      'A categoria da Shopee é o número da categoria na Shopee.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const value = Number(categoryId);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw domainProblem(
      'MARKETPLACE_CATEGORY',
      'A categoria da Shopee é o número da categoria na Shopee.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return value;
}

export function shopeeSign(partnerKey: string, base: string): string {
  return createHmac('sha256', partnerKey).update(base).digest('hex');
}
