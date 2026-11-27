import { describe, expect, it } from 'vitest';
import {
  buildRows,
  durationOf,
  endTimeOf,
  filterRows,
  paidAmount,
  paymentStatus,
  serviceIdFromEvent,
  serviceToEvent,
  isServiceEvent,
  summarize,
  upcoming,
  validatePayment,
} from './services';
import { accountBalance } from './accounts';
import { effectForNew, summarizeMonth } from './finance';
import type { Account, ServiceJob, Transaction } from './types';

const HOJE = '2026-11-27';
const svc = (p: Partial<ServiceJob>): ServiceJob => ({
  id: 's1',
  title: 'Instalação',
  typeId: null,
  clientId: 'c1',
  date: '2026-11-28',
  startTime: '09:00',
  amount: 20000,
  currency: 'EUR',
  status: 'scheduled',
  createdAt: '',
  updatedAt: '',
  ...p,
});
let n = 0;
const pay = (serviceId: string, amount: number, date = HOJE): Transaction => ({
  id: `p${++n}`,
  type: 'income',
  accountId: 'main',
  amount,
  description: 'Serviço',
  categoryId: null,
  date,
  serviceId,
  createdAt: `2026-11-27T10:00:${String(n).padStart(2, '0')}Z`,
  updatedAt: '',
  ...effectForNew(date, HOJE),
});
const conta: Account = { id: 'main', name: 'Principal', initialBalance: 0, currency: 'EUR', color: '#000', icon: 'wallet', isPrimary: true, archived: false, order: 0, createdAt: '', updatedAt: '' };

describe('serviços — pagamentos', () => {
  it('cadastrar um serviço não gera entrada nem muda o saldo', () => {
    const s = svc({});
    expect(paidAmount(s.id, [])).toBe(0);
    expect(accountBalance(conta, [], [], HOJE)).toBe(0);
    expect(paymentStatus(s, 0, HOJE)).toBe('pending');
  });

  it('pagamento parcial e depois integral', () => {
    const s = svc({});
    const p1 = pay('s1', 5000);
    expect(paymentStatus(s, paidAmount('s1', [p1]), HOJE)).toBe('partial');
    const p2 = pay('s1', 15000);
    expect(paymentStatus(s, paidAmount('s1', [p1, p2]), HOJE)).toBe('paid');
    expect(accountBalance(conta, [p1, p2], [], HOJE)).toBe(20000);
  });

  it('atrasado: data prevista passou e ainda falta receber', () => {
    const s = svc({ paymentDue: '2026-11-20' });
    expect(paymentStatus(s, 0, HOJE)).toBe('overdue');
    expect(paymentStatus(s, 5000, HOJE)).toBe('overdue');
    expect(paymentStatus(s, 20000, HOJE)).toBe('paid');
    expect(paymentStatus({ ...s, status: 'cancelled' }, 0, HOJE)).toBe('pending');
    expect(paymentStatus({ ...s, paymentDue: HOJE }, 0, HOJE)).toBe('pending');
  });

  it('impede pagar mais do que falta (evita duplicar entradas)', () => {
    const s = svc({});
    expect(validatePayment(s, 0, 20000)).toBeNull();
    expect(validatePayment(s, 20000, 1)).toMatch(/maior/);
    expect(validatePayment(s, 15000, 6000)).toMatch(/maior/);
    // corrigir um pagamento de 5.000 para 10.000 quando já foram pagos 15.000 (incluindo ele)
    expect(validatePayment(s, 15000, 10000, 5000)).toBeNull();
    expect(validatePayment(s, 0, 0)).toMatch(/maior que zero/);
  });

  it('mudar o status do serviço não altera o dinheiro recebido', () => {
    const txs = [pay('s1', 5000)];
    const a = buildRows([svc({ status: 'scheduled' })], txs, HOJE)[0];
    const b = buildRows([svc({ status: 'done' })], txs, HOJE)[0];
    expect(a.paid).toBe(b.paid);
    expect(txs).toHaveLength(1);
  });

  it('recebimento retroativo entra no mês mas não altera o saldo', () => {
    const ret = pay('s1', 8000, '2026-11-10');
    expect(ret.affectsBalance).toBe(false);
    expect(accountBalance(conta, [ret], [], HOJE)).toBe(0);
    expect(summarizeMonth([ret], '2026-11').income).toBe(8000);
    expect(paymentStatus(svc({}), paidAmount('s1', [ret]), HOJE)).toBe('partial');
  });

  it('estornar (excluir a entrada) volta a deixar o valor a receber', () => {
    const p1 = pay('s1', 20000);
    expect(paymentStatus(svc({}), paidAmount('s1', [p1]), HOJE)).toBe('paid');
    expect(paymentStatus(svc({}), paidAmount('s1', []), HOJE)).toBe('pending');
  });
});

describe('serviços — agenda e indicadores', () => {
  it('horário de término por duração e evento derivado do mesmo serviço', () => {
    expect(endTimeOf(svc({ durationMin: 90 }))).toBe('10:30');
    expect(endTimeOf(svc({ endTime: '12:00' }))).toBe('12:00');
    expect(durationOf(svc({ endTime: '11:15' }))).toBe(135);
    const ev = serviceToEvent(svc({ endTime: '11:00' }), 'Europe/Dublin', { clientName: 'Ana' });
    expect(isServiceEvent(ev)).toBe(true);
    expect(serviceIdFromEvent(ev)).toBe('s1');
    expect(ev.start).toBe('2026-11-28T09:00:00.000Z');
    expect(ev.end).toBe('2026-11-28T11:00:00.000Z');
    expect(ev.title).toBe('Instalação · Ana');
  });

  it('indicadores: agendados, concluídos, cancelados, previsto, recebido, a receber e atrasados', () => {
    const list = [
      svc({ id: 'a', amount: 10000, status: 'scheduled' }),
      svc({ id: 'b', amount: 30000, status: 'done', paymentDue: '2026-11-01' }),
      svc({ id: 'c', amount: 5000, status: 'cancelled' }),
    ];
    const rows = buildRows(list, [pay('b', 10000)], HOJE);
    const s = summarize(rows, (c) => c);
    expect(s).toMatchObject({ scheduled: 1, done: 1, cancelled: 1, expected: 40000, received: 10000, toReceive: 30000, overdueCount: 1, overdueAmount: 20000, missing: [] });
  });

  it('filtros por cliente, tipo, status e busca por nome', () => {
    const list = [svc({ id: 'a', clientId: 'ana', title: 'Pintura', typeId: 't1' }), svc({ id: 'b', clientId: 'bia', title: 'Elétrica', status: 'done' })];
    const rows = buildRows(list, [], HOJE);
    const name = (id: string | null) => (id === 'ana' ? 'Ana Souza' : 'Beatriz');
    expect(filterRows(rows, { clientId: 'ana' }, name).map((r) => r.service.id)).toEqual(['a']);
    expect(filterRows(rows, { typeId: 'none' }, name).map((r) => r.service.id)).toEqual(['b']);
    expect(filterRows(rows, { status: 'open' }, name).map((r) => r.service.id)).toEqual(['a']);
    expect(filterRows(rows, { search: 'souza' }, name).map((r) => r.service.id)).toEqual(['a']);
    expect(filterRows(rows, { search: 'elétr' }, name).map((r) => r.service.id)).toEqual(['b']);
  });

  it('próximos atendimentos ignoram concluídos, cancelados e passados', () => {
    const list = [
      svc({ id: 'a', date: '2026-11-26' }),
      svc({ id: 'b', date: HOJE, startTime: '08:00', endTime: '09:00' }),
      svc({ id: 'c', date: HOJE, startTime: '15:00' }),
      svc({ id: 'd', date: '2026-12-01', status: 'cancelled' }),
      svc({ id: 'e', date: '2026-12-02' }),
    ];
    expect(upcoming(list, HOJE, '10:00').map((s) => s.id)).toEqual(['c', 'e']);
  });
});
