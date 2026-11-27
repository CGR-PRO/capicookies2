import type { ReactElement } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Loader, RotateCcw, XCircle, CircleDollarSign, CircleDashed } from 'lucide-react';
import { Badge } from '../ui/Glass';
import { PAYMENT_STATUS_LABELS, SERVICE_STATUS_LABELS } from '../../lib/services';
import type { PaymentStatus, ServiceStatus } from '../../lib/types';

const STATUS_META: Record<ServiceStatus, { tone: 'neutral' | 'good' | 'warning' | 'critical' | 'info'; icon: ReactElement }> = {
  scheduled: { tone: 'info', icon: <CalendarClock size={12} /> },
  in_progress: { tone: 'warning', icon: <Loader size={12} /> },
  done: { tone: 'good', icon: <CheckCircle2 size={12} /> },
  rescheduled: { tone: 'neutral', icon: <RotateCcw size={12} /> },
  cancelled: { tone: 'critical', icon: <XCircle size={12} /> },
};


const PAY_META: Record<PaymentStatus, { tone: 'neutral' | 'good' | 'warning' | 'critical' | 'info'; icon: ReactElement }> = {
  pending: { tone: 'neutral', icon: <Clock size={12} /> },
  partial: { tone: 'warning', icon: <CircleDashed size={12} /> },
  paid: { tone: 'good', icon: <CircleDollarSign size={12} /> },
  overdue: { tone: 'critical', icon: <AlertTriangle size={12} /> },
};

export function ServiceStatusBadge({ status }: { status: ServiceStatus }) {
  const m = STATUS_META[status];
  return (
    <Badge tone={m.tone} icon={m.icon}>
      {SERVICE_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const m = PAY_META[status];
  return (
    <Badge tone={m.tone} icon={m.icon}>
      {PAYMENT_STATUS_LABELS[status]}
    </Badge>
  );
}
