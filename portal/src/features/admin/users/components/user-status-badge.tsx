'use client';

import React from 'react';
import { Badge, statusTone } from '@/components/ui/Badge';

export function UserStatusBadge({ status, label }: { status?: string | null; label?: string }) {
  const clean = String(status || 'active').trim().toLowerCase();
  return <Badge tone={statusTone(clean)}>{label || clean.replace(/_/g, ' ')}</Badge>;
}
