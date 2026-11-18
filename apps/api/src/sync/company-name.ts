export function companyKey(value: string): string {
  const normalized = value.normalize('NFD').replace(/\p{M}/gu, '');
  const slug = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'empresa';
}

export function sameCompany(left: string, right: string): boolean {
  const a = left.trim();
  const b = right.trim();
  if (!a || !b) return false;
  return companyKey(a) === companyKey(b) || a.toLowerCase() === b.toLowerCase();
}
