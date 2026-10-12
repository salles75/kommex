export function compareExpiry(left: string | null, right: string | null): number {
  if (left && right && left !== right) return left < right ? -1 : 1;
  if (left && !right) return -1;
  if (!left && right) return 1;
  return 0;
}
