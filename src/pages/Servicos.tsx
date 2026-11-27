import { useMemo, useState, useLayoutEffect as useResetEffect, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Briefcase,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Copy,
  HandCoins,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Tags,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useData } from '../store/DataProvider';
import { useFinance } from '../store/useFinance';
import { useToast } from '../store/ToastProvider';
import { useConfirm } from '../components/ui/ConfirmDialog';
import { GlassCard, PageHeader, EmptyState, Segmented, Badge } from '../components/ui/Glass';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Field, FormRow } from '../components/ui/Field';
import { MonthYearPicker } from '../components/ui/MonthYearPicker';
import { ServiceForm } from '../components/services/ServiceForm';
import { ServicePaymentDialog } from '../components/services/ServicePaymentDialog';
import { PaymentStatusBadge, ServiceStatusBadge } from '../components/services/ServiceBadges';
import { formatMoney } from '../lib/money';
import { addDays, addMonths, formatDate, formatMonth, isValidDateStr, isValidTimeStr, relativeDay, timeInTz } from '../lib/dates';
import {
  PAYMENT_STATUS_LABELS,
  SERVICE_STATUS_LABELS,
  SERVICE_TYPE_COLORS,
  buildRows,
  endTimeOf,
  filterRows,
  sortRows,
  summarize,
  upcoming,
  type ServiceFilter,
} from '../lib/services';
import type { PaymentStatus, ServiceJob, ServiceStatus, ServiceType } from '../lib/types';

type Tab = 'servicos' | 'clientes' | 'tipos';
type Period = 'month' | 'next30' | 'all' | 'custom';

/* ---------------- Reagendar ---------------- */

function RescheduleDialog({ service, onClose }: { service: ServiceJob | null; onClose(): void }) {
  const { rescheduleService } = useData();
  const toast = useToast();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useResetEffect(() => {
    if (!service) return;
    setDate(service.date);
    setTime(service.startTime);
    setError(null);
  }, [service]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!service) return;
    if (!isValidDateStr(date) || !isValidTimeStr(time)) {
      setError('Informe a nova data e o horário.');
      return;
    }
    setSaving(true);
    try {
      await rescheduleService(service.id, date, time);
      toast.success(`Reagendado para ${formatDate(date)} às ${time}.`);
      onClose();
    } catch (er) {
      setError((er as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={!!service}
      onClose={onClose}
      size="sm"
      title="Reagendar serviço"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="resched-form" loading={saving}>
            Reagendar
          </Button>
        </>
      }
    >
      {service && (
        <form id="resched-form" className="form" onSubmit={submit} noValidate>
          <p className="muted small">
            <strong>{service.title}</strong> · atual: {formatDate(service.date)} às {service.startTime}. A duração é mantida.
          </p>
          <FormRow>
            <Field label="Nova data" required>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Novo horário" required>
              <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </FormRow>
          {error && <p className="field__error">{error}</p>}
        </form>
      )}
    </Modal>
  );
}

/* ---------------- Tipos de serviço ---------------- */

function TypesPanel() {
  const { serviceTypes, services, saveServiceType, setServiceTypeArchived, moveServiceType, deleteServiceType } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<ServiceType | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(SERVICE_TYPE_COLORS[0]);
  const list = [...serviceTypes].sort((a, b) => a.order - b.order);
  const count = (id: string) => services.filter((s) => s.typeId === id).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await saveServiceType({ id: editing?.id, name, color });
      toast.success(editing ? 'Tipo atualizado.' : 'Tipo criado.');
      setEditing(null);
      setName('');
    } catch (er) {
      toast.error((er as Error).message);
    }
  };

  return (
    <GlassCard title="Tipos de serviço" icon={<Tags size={18} />}>
      <p className="muted small">Crie e organize suas próprias categorias. Tipos em uso podem ser arquivados (somem dos formulários, mas o histórico fica).</p>
      <form className="type-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="type-name">
          Nome do tipo
        </label>
        <input id="type-name" className="input" placeholder={editing ? 'Novo nome' : 'Novo tipo (ex.: Manutenção)'} value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
        <div className="color-picker" role="radiogroup" aria-label="Cor do tipo">
          {SERVICE_TYPE_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={`Cor ${c}`} className={`color-swatch${c === color ? ' is-active' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <Button type="submit" size="sm" variant="primary" icon={editing ? <Pencil size={15} /> : <Plus size={15} />}>
          {editing ? 'Salvar' : 'Adicionar'}
        </Button>
        {editing && (
          <Button type="button" size="sm" variant="ghost" onClick={() => { setEditing(null); setName(''); }}>
            Cancelar
          </Button>
        )}
      </form>
      {list.length === 0 ? (
        <EmptyState icon={<Tags size={26} />} title="Nenhum tipo ainda">
          Exemplos: Manutenção, Consultoria, Aula particular.
        </EmptyState>
      ) : (
        <ul className="category-list">
          {list.map((t, i) => (
            <li key={t.id} className={`category-item${t.archived ? ' is-archived' : ''}`}>
              <span className="cat-dot" style={{ background: t.color }} aria-hidden />
              <span className="category-item__name">
                {t.name}
                <span className="muted small"> · {count(t.id)} serviço(s){t.archived ? ' · arquivado' : ''}</span>
              </span>
              <button className="icon-btn" disabled={i === 0} onClick={() => moveServiceType(t.id, -1)} aria-label={`Subir ${t.name}`}>
                <ArrowUp size={15} />
              </button>
              <button className="icon-btn" disabled={i === list.length - 1} onClick={() => moveServiceType(t.id, 1)} aria-label={`Descer ${t.name}`}>
                <ArrowDown size={15} />
              </button>
              <button className="icon-btn" onClick={() => { setEditing(t); setName(t.name); setColor(t.color); }} aria-label={`Editar ${t.name}`}>
                <Pencil size={15} />
              </button>
              <button className="icon-btn" onClick={() => setServiceTypeArchived(t.id, !t.archived)} aria-label={t.archived ? `Reativar ${t.name}` : `Arquivar ${t.name}`}>
                {t.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              </button>
              {count(t.id) === 0 && (
                <button
                  className="icon-btn icon-btn--danger"
                  aria-label={`Excluir ${t.name}`}
                  onClick={async () => {
                    if (!(await confirm({ title: `Excluir “${t.name}”?`, message: 'O tipo não está em uso e será removido.', confirmLabel: 'Excluir', danger: true }))) return;
                    try {
                      await deleteServiceType(t.id);
                    } catch (er) {
                      toast.error((er as Error).message);
                    }
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

/* ---------------- Clientes ---------------- */

function ClientsPanel({ onFilterClient }: { onFilterClient(id: string): void }) {
  const { clients, services, transactions, today, saveClient, deleteClient } = useData();
  const { toPrimary, primary } = useFinance();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string; phone: string; email: string; address: string; notes: string } | null>(null);
  const rows = useMemo(() => buildRows(services, transactions, today), [services, transactions, today]);
  const list = clients
    .filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()) || (c.phone ?? '').includes(q.trim()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const stats = (id: string) => {
    const mine = rows.filter((r) => r.service.clientId === id);
    const s = summarize(mine, toPrimary);
    return { count: mine.length, ...s };
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await saveClient(editing);
      toast.success('Cliente atualizado.');
      setEditing(null);
    } catch (er) {
      toast.error((er as Error).message);
    }
  };

  return (
    <GlassCard title={`Clientes (${clients.length})`} icon={<Users size={18} />}>
      <div className="search-input">
        <Search size={16} aria-hidden />
        <input className="input input--sm" placeholder="Buscar cliente…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cliente" />
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Users size={26} />} title={clients.length ? 'Nenhum cliente encontrado' : 'Nenhum cliente ainda'}>
          Os clientes são criados automaticamente ao cadastrar um serviço.
        </EmptyState>
      ) : (
        <ul className="client-list">
          {list.map((c) => {
            const st = stats(c.id);
            return (
              <li key={c.id} className="client-row">
                <div className="client-row__main">
                  <strong>{c.name}</strong>
                  <span className="muted small">
                    {c.phone && (
                      <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="inline-flex">
                        <Phone size={12} aria-hidden /> {c.phone}
                      </a>
                    )}
                    {c.email ? ` · ${c.email}` : ''}
                  </span>
                  <span className="muted small">
                    {st.count} serviço(s) · recebido {formatMoney(st.received, primary)} · a receber {formatMoney(st.toReceive, primary)}
                    {st.overdueCount ? ` · ${st.overdueCount} atrasado(s)` : ''}
                  </span>
                </div>
                <div className="tx-row__actions">
                  <button className="icon-btn" onClick={() => onFilterClient(c.id)} aria-label={`Ver serviços de ${c.name}`} title="Ver serviços">
                    <Briefcase size={16} />
                  </button>
                  <button className="icon-btn" onClick={() => setEditing({ id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', notes: c.notes ?? '' })} aria-label={`Editar ${c.name}`}>
                    <Pencil size={16} />
                  </button>
                  {st.count === 0 && (
                    <button
                      className="icon-btn icon-btn--danger"
                      aria-label={`Excluir ${c.name}`}
                      onClick={async () => {
                        if (!(await confirm({ title: `Excluir ${c.name}?`, message: 'O cliente não tem serviços e será removido.', confirmLabel: 'Excluir', danger: true }))) return;
                        await deleteClient(c.id).catch((er) => toast.error((er as Error).message));
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="sm"
        title="Editar cliente"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="client-form">
              Salvar
            </Button>
          </>
        }
      >
        {editing && (
          <form id="client-form" className="form" onSubmit={save} noValidate>
            <Field label="Nome" required>
              <input className="input" value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <FormRow>
              <Field label="Telefone">
                <input className="input" type="tel" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />
              </Field>
              <Field label="E-mail">
                <input className="input" type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
              </Field>
            </FormRow>
            <Field label="Endereço">
              <input className="input" value={editing.address} onChange={(e) => setEditing({ ...editing, address: e.target.value })} />
            </Field>
            <Field label="Observações">
              <textarea className="input" rows={2} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </Field>
          </form>
        )}
      </Modal>
    </GlassCard>
  );
}

/* ---------------- Página ---------------- */

export default function Servicos() {
  const { services, transactions, clients, serviceTypes, today, settings, clientById, serviceTypeById, setServiceStatus, duplicateService, deleteService } = useData();
  const { toPrimary, primary } = useFinance();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('servicos');
  const [period, setPeriod] = useState<Period>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 30));
  const [clientId, setClientId] = useState('all');
  const [typeId, setTypeId] = useState('all');
  const [status, setStatus] = useState<ServiceFilter['status']>('all');
  const [payment, setPayment] = useState<PaymentStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<{ open: boolean; editing: ServiceJob | null }>({ open: false, editing: null });
  const [paying, setPaying] = useState<ServiceJob | null>(null);
  const [resched, setResched] = useState<ServiceJob | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const range = useMemo(() => {
    if (period === 'month') return { from: `${month}-01`, to: addDays(addMonths(`${month}-01`, 1), -1) };
    if (period === 'next30') return { from: today, to: addDays(today, 30) };
    if (period === 'custom') return { from: isValidDateStr(from) ? from : undefined, to: isValidDateStr(to) ? to : undefined };
    return { from: undefined, to: undefined };
  }, [period, month, from, to, today]);

  const allRows = useMemo(() => buildRows(services, transactions, today), [services, transactions, today]);
  const rows = useMemo(
    () => sortRows(filterRows(allRows, { ...range, clientId, typeId, status, payment, search }, (id) => clientById(id)?.name ?? '')),
    [allRows, range, clientId, typeId, status, payment, search, clientById],
  );
  const sum = useMemo(() => summarize(rows, toPrimary), [rows, toPrimary]);
  const nowTime = timeInTz(new Date(), settings.timezone);
  const next = useMemo(() => upcoming(services, today, nowTime, 5), [services, today, nowTime]);
  const fmt = (c: number) => formatMoney(c, primary);
  const firstYear = useMemo(() => services.reduce((y, s) => Math.min(y, Number(s.date.slice(0, 4))), Number(today.slice(0, 4))), [services, today]);
  const filtersOn = clientId !== 'all' || typeId !== 'all' || status !== 'all' || payment !== 'all' || !!search;

  const remove = async (s: ServiceJob) => {
    const r = allRows.find((x) => x.service.id === s.id);
    const ok = await confirm({
      title: `Excluir “${s.title}”?`,
      message: r && r.paid > 0 ? `O serviço sai da agenda. Os ${formatMoney(r.paid, s.currency)} já recebidos continuam no financeiro como entrada (para remover o dinheiro, estorne o pagamento antes).` : 'O serviço sai da lista e da agenda.',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteService(s.id);
      toast.success('Serviço excluído.');
    } catch {
      toast.error('Não foi possível excluir.');
    }
  };

  const duplicate = async (s: ServiceJob) => {
    try {
      const copy = await duplicateService(s.id);
      toast.success('Serviço duplicado. Ajuste a data da cópia.');
      setForm({ open: true, editing: copy });
    } catch (er) {
      toast.error((er as Error).message);
    }
  };

  const changeStatus = async (s: ServiceJob, st: ServiceStatus) => {
    await setServiceStatus(s.id, st);
    toast.success(`Status: ${SERVICE_STATUS_LABELS[st]}.`);
  };

  return (
    <div className="page">
      <PageHeader
        title="Meus Serviços"
        subtitle="Serviços, clientes e recebimentos. O dinheiro só entra no financeiro quando você registra o pagamento."
        actions={
          <Button variant="primary" icon={<Plus size={18} />} onClick={() => setForm({ open: true, editing: null })}>
            Adicionar serviço
          </Button>
        }
      />

      <Segmented
        label="Seção"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'servicos', label: 'Serviços', icon: <Briefcase size={15} /> },
          { value: 'clientes', label: 'Clientes', icon: <Users size={15} /> },
          { value: 'tipos', label: 'Tipos', icon: <Tags size={15} /> },
        ]}
      />

      {tab === 'tipos' && <TypesPanel />}
      {tab === 'clientes' && (
        <ClientsPanel
          onFilterClient={(id) => {
            setClientId(id);
            setPeriod('all');
            setTab('servicos');
          }}
        />
      )}

      {tab === 'servicos' && (
        <>
          <div className="toolbar glass toolbar--wrap svc-toolbar">
            <Segmented
              size="sm"
              label="Período"
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'month', label: 'Mês' },
                { value: 'next30', label: 'Próximos 30 dias' },
                { value: 'all', label: 'Tudo' },
                { value: 'custom', label: 'Personalizado' },
              ]}
            />
            {period === 'month' && <MonthYearPicker value={month} onChange={setMonth} minYear={firstYear} maxYear={Number(today.slice(0, 4)) + 2} current={today.slice(0, 7)} />}
            {period === 'custom' && (
              <div className="date-range">
                <input className="input input--sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Data inicial" />
                <span className="muted">até</span>
                <input className="input input--sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Data final" />
              </div>
            )}
            <div className="search-input svc-search">
              <Search size={16} aria-hidden />
              <input className="input input--sm" placeholder="Cliente ou serviço…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Pesquisar por cliente ou serviço" />
            </div>
            <button type="button" className="link-btn only-mobile" aria-expanded={filtersOpen} aria-controls="svc-filters" onClick={() => setFiltersOpen((v) => !v)}>
              {filtersOpen ? 'Ocultar filtros' : `Filtros${filtersOn ? ' (ativos)' : ''}`}
            </button>
            <div id="svc-filters" className={`toolbar__filters svc-filters${filtersOpen ? ' is-open' : ''}`}>
              <select className="input input--sm" value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label="Cliente">
                <option value="all">Todos os clientes</option>
                {[...clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select className="input input--sm" value={typeId} onChange={(e) => setTypeId(e.target.value)} aria-label="Tipo de serviço">
                <option value="all">Todos os tipos</option>
                <option value="none">Sem tipo</option>
                {[...serviceTypes].sort((a, b) => a.order - b.order).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select className="input input--sm" value={status} onChange={(e) => setStatus(e.target.value as ServiceFilter['status'])} aria-label="Status do serviço">
                <option value="all">Todos os status</option>
                <option value="open">Em aberto</option>
                {(Object.keys(SERVICE_STATUS_LABELS) as ServiceStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {SERVICE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
              <select className="input input--sm" value={payment} onChange={(e) => setPayment(e.target.value as PaymentStatus | 'all')} aria-label="Status do pagamento">
                <option value="all">Todos os pagamentos</option>
                {(Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {PAYMENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
              {filtersOn && (
                <button
                  className="link-btn"
                  onClick={() => {
                    setClientId('all');
                    setTypeId('all');
                    setStatus('all');
                    setPayment('all');
                    setSearch('');
                  }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>

          <div className="svc-stats">
            <GlassCard className="stat-card" title="Agendados" icon={<CalendarClock size={18} />}>
              <p className="stat-value">{sum.scheduled}</p>
            </GlassCard>
            <GlassCard className="stat-card" title="Concluídos" icon={<CheckCircle2 size={18} />}>
              <p className="stat-value">{sum.done}</p>
            </GlassCard>
            <GlassCard className="stat-card" title="Cancelados" icon={<XCircle size={18} />}>
              <p className="stat-value">{sum.cancelled}</p>
            </GlassCard>
            <GlassCard className="stat-card" title="Faturamento previsto" icon={<TrendingUp size={18} />}>
              <p className="stat-value">{fmt(sum.expected)}</p>
            </GlassCard>
            <GlassCard className="stat-card stat-card--income" title="Total recebido" icon={<Wallet size={18} />}>
              <p className="stat-value amount--income">{fmt(sum.received)}</p>
            </GlassCard>
            <GlassCard className="stat-card" title="Total a receber" icon={<HandCoins size={18} />}>
              <p className="stat-value">{fmt(sum.toReceive)}</p>
            </GlassCard>
            <GlassCard className={`stat-card${sum.overdueCount ? ' stat-card--expense' : ''}`} title="Pagamentos atrasados" icon={<AlertTriangle size={18} />}>
              <p className={`stat-value${sum.overdueCount ? ' amount--expense' : ''}`}>{fmt(sum.overdueAmount)}</p>
              <p className="muted small">{sum.overdueCount} serviço(s)</p>
            </GlassCard>
            <GlassCard className="stat-card" title="Próximos atendimentos" icon={<CalendarCheck size={18} />}>
              {next.length === 0 ? (
                <p className="muted small">Nenhum atendimento futuro.</p>
              ) : (
                <ul className="mini-list">
                  {next.slice(0, 3).map((s) => (
                    <li key={s.id}>
                      <button className="link-btn" onClick={() => setForm({ open: true, editing: s })}>
                        {relativeDay(s.date, today)} {s.startTime} · {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </div>
          {sum.missing.length > 0 && <p className="muted small">Totais em {primary}. Sem cotação agora para {sum.missing.join(', ')}: esses valores não entram nos totais.</p>}

          <GlassCard
            title={`${rows.length} serviço${rows.length === 1 ? '' : 's'}${period === 'month' ? ` em ${formatMonth(month)}` : ''}`}
            icon={<Briefcase size={18} />}
          >
            {rows.length === 0 ? (
              <EmptyState
                icon={<Briefcase size={28} />}
                title={services.length ? 'Nenhum serviço para os filtros' : 'Nenhum serviço cadastrado'}
                action={
                  <Button size="sm" variant="primary" onClick={() => setForm({ open: true, editing: null })}>
                    Adicionar serviço
                  </Button>
                }
              />
            ) : (
              <ul className="svc-list">
                {rows.map(({ service: s, paid, remaining, payment: ps }) => {
                  const type = serviceTypeById(s.typeId);
                  const client = clientById(s.clientId);
                  return (
                    <li key={s.id} className={`svc-row${s.status === 'cancelled' ? ' is-cancelled' : ''}`} style={{ ['--svc-color' as string]: type?.color ?? '#1baf7a' }}>
                      <button className="svc-row__when" onClick={() => setForm({ open: true, editing: s })} aria-label={`Abrir ${s.title}`}>
                        <span className="svc-row__day">{formatDate(s.date, { year: false })}</span>
                        <span className="muted small">
                          {s.startTime}–{endTimeOf(s)}
                        </span>
                      </button>
                      <div className="svc-row__main">
                        <button className="svc-row__title" onClick={() => setForm({ open: true, editing: s })}>
                          {s.title}
                        </button>
                        <span className="muted small">
                          {client?.name ?? 'Sem cliente'}
                          {type ? ` · ${type.name}` : ''}
                          {s.address && (
                            <>
                              {' · '}
                              <MapPin size={11} aria-hidden /> {s.address}
                            </>
                          )}
                        </span>
                        <span className="svc-row__badges">
                          <ServiceStatusBadge status={s.status} />
                          <PaymentStatusBadge status={ps} />
                          {s.reschedules?.length ? <Badge tone="neutral">{s.reschedules.length}× reagendado</Badge> : null}
                        </span>
                      </div>
                      <div className="svc-row__money">
                        <strong>{formatMoney(s.amount, s.currency)}</strong>
                        <span className="muted small">{remaining > 0 ? `falta ${formatMoney(remaining, s.currency)}` : paid > 0 ? 'recebido' : '—'}</span>
                      </div>
                      <div className="svc-row__actions">
                        {remaining > 0 && s.status !== 'cancelled' && (
                          <Button size="sm" variant="primary" icon={<CircleDollarSign size={14} />} onClick={() => setPaying(s)}>
                            Registrar pagamento
                          </Button>
                        )}
                        <label className="sr-only" htmlFor={`st-${s.id}`}>
                          Status de {s.title}
                        </label>
                        <select id={`st-${s.id}`} className="input input--sm svc-status-select" value={s.status} onChange={(e) => changeStatus(s, e.target.value as ServiceStatus)}>
                          {(Object.keys(SERVICE_STATUS_LABELS) as ServiceStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {SERVICE_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        <button className="icon-btn" onClick={() => setResched(s)} aria-label={`Reagendar ${s.title}`} title="Reagendar">
                          <RotateCcw size={16} />
                        </button>
                        <button className="icon-btn" onClick={() => duplicate(s)} aria-label={`Duplicar ${s.title}`} title="Duplicar">
                          <Copy size={16} />
                        </button>
                        <button className="icon-btn" onClick={() => setForm({ open: true, editing: s })} aria-label={`Editar ${s.title}`} title="Editar">
                          <Pencil size={16} />
                        </button>
                        <button className="icon-btn icon-btn--danger" onClick={() => remove(s)} aria-label={`Excluir ${s.title}`} title="Excluir">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassCard>
        </>
      )}

      <ServiceForm open={form.open} editing={form.editing} onClose={() => setForm({ open: false, editing: null })} />
      <ServicePaymentDialog service={paying} onClose={() => setPaying(null)} />
      <RescheduleDialog service={resched} onClose={() => setResched(null)} />
    </div>
  );
}
