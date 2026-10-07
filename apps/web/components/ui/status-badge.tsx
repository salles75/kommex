import { humanizeStatus } from '@/lib/format';

import { Badge } from './page';

export function statusTone(
  status: string,
): 'neutral' | 'success' | 'warning' | 'danger' {
  const normalized = status.toUpperCase();
  if (['ACTIVE', 'APPROVED', 'RECEIVED', 'CONFIRMED', 'COMPLETED', 'SHIPPED', 'CHECKED'].includes(normalized)) {
    return 'success';
  }
  if (['CANCELED', 'CANCELLED', 'BLOCKED', 'REJECTED'].includes(normalized)) {
    return 'danger';
  }
  if (['DRAFT', 'PENDING', 'PROCESSING', 'RESERVED', 'PICKING', 'IN_PROGRESS'].includes(normalized)) {
    return 'warning';
  }
  return 'neutral';
}

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}): React.ReactNode {
  return <Badge tone={statusTone(status)}>{label ?? humanizeStatus(status)}</Badge>;
}
