/**
 * Meus Serviços — lógica pura (sem React), coberta por testes.
 *
 * Regras:
 * - Cadastrar um serviço NÃO gera entrada financeira.
 * - Dinheiro só entra quando um pagamento é registrado: cada pagamento é uma entrada
 *   (Transaction) com `serviceId`, sujeita à regra de lançamentos atuais/retroativos.
 * - O status de pagamento é sempre calculado a partir dessas entradas (nunca gravado),
 *   então mudar o status do serviço nunca cria nem duplica dinheiro.
 */
import { zonedToUtc } from './dates';
import type { AgendaEvent, PaymentStatus, ServiceJob, ServiceStatus, ServiceType, Transaction } from './types';

export const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  scheduled: 'Agendado',
  in_progress: 'Em andamento',
  done: 'Concluído',
  rescheduled: 'Reagendado',
  cancelled: 'Cancelado',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Pendente',
  partial: 'Parcialmente pago',
  paid: 'Pago',
  overdue: 'Atrasado',
};

export const PAYMENT_METHODS = ['Dinheiro', 'Transferência bancária', 'PIX', 'MB WAY', 'Revolut', 'Cartão de débito', 'Cartão de crédito', 'PayPal', 'Outro'];

export const SERVICE_TYPE_COLORS = ['#2a78d6', '#1baf7a', '#6250d6', '#eb6834', '#e87ba4', '#eda100', '#1f5fa8', '#008300'];

export const DEFAULT_DURATION_MIN = 60;

/** Pagamentos (entradas) registrados para o serviço. */
export function paymentsOf(serviceId: string, transactions: Transaction[]): Transaction[] {
  return transactions
    .filter((t) => t.serviceId === serviceId && t.type === 'income')
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date < b.date ? -1 : 1));
}

export function paidAmount(serviceId: string, transactions: Transaction[]): number {
  return paymentsOf(serviceId, transactions).reduce((s, t) => s + t.amount, 0);
}

export function remainingAmount(s: Pick<ServiceJob, 'amount'>, paid: number): number {
  return Math.max(0, s.amount - paid);
}

/**
 * Status de pagamento: "Atrasado" quando ainda falta receber algo e a data prevista
 * de pagamento já passou (serviços cancelados nunca ficam atrasados).
 */
export function paymentStatus(s: Pick<ServiceJob, 'amount' | 'paymentDue' | 'status'>, paid: number, today: string): PaymentStatus {
  if (s.amount > 0 && paid >= s.amount) return 'paid';
  const remaining = remainingAmount(s, paid);
  if (s.status !== 'cancelled' && remaining > 0 && s.paymentDue && s.paymentDue < today) return 'overdue';
  return paid > 0 ? 'partial' : 'pending';
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number): string {
  const v = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

/** Horário de término: o informado, ou início + duração (padrão 60 min). */
export function endTimeOf(s: Pick<ServiceJob, 'startTime' | 'endTime' | 'durationMin'>): string {
  if (s.endTime) return s.endTime;
  return fromMinutes(toMinutes(s.startTime) + (s.durationMin && s.durationMin > 0 ? s.durationMin : DEFAULT_DURATION_MIN));
}

export function durationOf(s: Pick<ServiceJob, 'startTime' | 'endTime' | 'durationMin'>): number {
  if (s.endTime) return Math.max(0, toMinutes(s.endTime) - toMinutes(s.startTime));
  return s.durationMin && s.durationMin > 0 ? s.durationMin : DEFAULT_DURATION_MIN;
}

export const SERVICE_EVENT_PREFIX = 'servico:';

export function isServiceEvent(e: Pick<AgendaEvent, 'id'>): boolean {
  return e.id.startsWith(SERVICE_EVENT_PREFIX);
}

export function serviceIdFromEvent(e: Pick<AgendaEvent, 'id'>): string {
  return e.id.slice(SERVICE_EVENT_PREFIX.length);
}

/**
 * Representação do serviço no calendário. Não é gravada: é derivada do próprio serviço,
 * então editar pela agenda ou pela página de serviços altera o mesmo registro.
 */
export function serviceToEvent(s: ServiceJob, tz: string, opts: { clientName?: string; type?: ServiceType }): AgendaEvent {
  const start = zonedToUtc(s.date, s.startTime, tz);
  const endStr = endTimeOf(s);
  let end = zonedToUtc(s.date, endStr, tz);
  if (end <= start) end = new Date(start.getTime() + durationOf(s) * 60_000);
  return {
    id: `${SERVICE_EVENT_PREFIX}${s.id}`,
    kind: 'event',
    title: `${s.title}${opts.clientName ? ` · ${opts.clientName}` : ''}`,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: false,
    location: s.address,
    notes: s.notes,
    reminderMinutes: null,
    done: s.status === 'done' || s.status === 'cancelled',
    color: opts.type?.color ?? '#1baf7a',
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export interface ServiceFilter {
  from?: string;
  to?: string;
  clientId?: string | 'all';
  typeId?: string | 'all' | 'none';
  status?: ServiceStatus | 'all' | 'open';
  payment?: PaymentStatus | 'all';
  search?: string;
}

export interface ServiceRow {
  service: ServiceJob;
  paid: number;
  remaining: number;
  payment: PaymentStatus;
}

export function buildRows(services: ServiceJob[], transactions: Transaction[], today: string): ServiceRow[] {
  const paidBy = new Map<string, number>();
  for (const t of transactions) if (t.serviceId && t.type === 'income') paidBy.set(t.serviceId, (paidBy.get(t.serviceId) ?? 0) + t.amount);
  return services.map((s) => {
    const paid = paidBy.get(s.id) ?? 0;
    return { service: s, paid, remaining: remainingAmount(s, paid), payment: paymentStatus(s, paid, today) };
  });
}

export function filterRows(rows: ServiceRow[], f: ServiceFilter, clientName: (id: string | null) => string): ServiceRow[] {
  const q = f.search?.trim().toLowerCase();
  return rows.filter(({ service: s, payment }) => {
    if (f.from && s.date < f.from) return false;
    if (f.to && s.date > f.to) return false;
    if (f.clientId && f.clientId !== 'all' && s.clientId !== f.clientId) return false;
    if (f.typeId && f.typeId !== 'all' && (f.typeId === 'none' ? s.typeId !== null : s.typeId !== f.typeId)) return false;
    if (f.status === 'open' && (s.status === 'done' || s.status === 'cancelled')) return false;
    if (f.status && f.status !== 'all' && f.status !== 'open' && s.status !== f.status) return false;
    if (f.payment && f.payment !== 'all' && payment !== f.payment) return false;
    if (q && !s.title.toLowerCase().includes(q) && !clientName(s.clientId).toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sortRows(rows: ServiceRow[]): ServiceRow[] {
  return [...rows].sort((a, b) => (a.service.date === b.service.date ? a.service.startTime.localeCompare(b.service.startTime) : a.service.date < b.service.date ? -1 : 1));
}

export interface ServiceSummary {
  scheduled: number;
  done: number;
  cancelled: number;
  /** Faturamento previsto: valor de todos os serviços não cancelados. */
  expected: number;
  received: number;
  toReceive: number;
  overdueCount: number;
  overdueAmount: number;
  /** Moedas sem cotação (excluídas dos totais). */
  missing: string[];
}

/** Indicadores. Valores convertidos para a moeda de exibição; sem cotação, ficam de fora e são sinalizados. */
export function summarize(rows: ServiceRow[], convert: (cents: number, currency: string) => number | null): ServiceSummary {
  const sum: ServiceSummary = { scheduled: 0, done: 0, cancelled: 0, expected: 0, received: 0, toReceive: 0, overdueCount: 0, overdueAmount: 0, missing: [] };
  const missing = new Set<string>();
  const add = (key: 'expected' | 'received' | 'toReceive' | 'overdueAmount', cents: number, cur: string) => {
    if (!cents) return;
    const v = convert(cents, cur);
    if (v === null) missing.add(cur);
    else sum[key] += v;
  };
  for (const r of rows) {
    const s = r.service;
    if (s.status === 'cancelled') sum.cancelled++;
    else if (s.status === 'done') sum.done++;
    else sum.scheduled++;
    // O que foi recebido conta sempre (até de serviço cancelado, se houve pagamento).
    add('received', r.paid, s.currency);
    if (s.status === 'cancelled') continue;
    add('expected', s.amount, s.currency);
    add('toReceive', r.remaining, s.currency);
    if (r.payment === 'overdue') {
      sum.overdueCount++;
      add('overdueAmount', r.remaining, s.currency);
    }
  }
  sum.missing = [...missing];
  return sum;
}

/** Próximos atendimentos (a partir de agora), sem concluídos/cancelados. */
export function upcoming(services: ServiceJob[], today: string, nowTime: string, limit = 6): ServiceJob[] {
  return services
    .filter((s) => s.status !== 'done' && s.status !== 'cancelled' && (s.date > today || (s.date === today && endTimeOf(s) >= nowTime)))
    .sort((a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date < b.date ? -1 : 1))
    .slice(0, limit);
}

/** Valida um pagamento novo ou corrigido; devolve a mensagem de erro ou null. */
export function validatePayment(service: Pick<ServiceJob, 'amount'>, alreadyPaid: number, amount: number, editingAmount = 0): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return 'Informe um valor maior que zero.';
  const remaining = service.amount - (alreadyPaid - editingAmount);
  if (amount > remaining) return 'O valor é maior do que o que falta receber deste serviço.';
  return null;
}
