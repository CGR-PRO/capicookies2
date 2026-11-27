import { useLayoutEffect as useResetEffect, useMemo, useState, type FormEvent } from 'react';
import { CircleDollarSign, Pencil, Undo2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Field, FormRow } from '../ui/Field';
import { Button } from '../ui/Button';
import { MoneyInput } from '../ui/MoneyInput';
import { Segmented } from '../ui/Glass';
import { useConfirm } from '../ui/ConfirmDialog';
import { useData } from '../../store/DataProvider';
import { useToast } from '../../store/ToastProvider';
import { ServicePaymentDialog } from './ServicePaymentDialog';
import { PaymentStatusBadge } from './ServiceBadges';
import { CURRENCIES } from '../../lib/currency';
import { formatMoney } from '../../lib/money';
import { formatDate, isValidDateStr, isValidTimeStr } from '../../lib/dates';
import { PAYMENT_METHODS, SERVICE_STATUS_LABELS, durationOf, paidAmount, paymentStatus, paymentsOf, remainingAmount, toMinutes } from '../../lib/services';
import type { ServiceJob, ServiceStatus, Transaction } from '../../lib/types';

interface Props {
  open: boolean;
  onClose(): void;
  editing?: ServiceJob | null;
  initialDate?: string;
  initialTime?: string;
}

type Errors = Partial<Record<'title' | 'client' | 'date' | 'start' | 'end' | 'amount' | 'email' | 'due', string>>;

/** Cadastro e edição de serviços (o mesmo registro aparece na agenda). */
export function ServiceForm({ open, onClose, editing, initialDate, initialTime }: Props) {
  const { serviceTypes, clients, clientById, saveService, transactions, today, primaryAccount, deleteTransaction, accountById } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const [title, setTitle] = useState('');
  const [typeId, setTypeId] = useState('');
  const [clientName, setClientName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('09:00');
  const [endMode, setEndMode] = useState<'end' | 'duration'>('end');
  const [end, setEnd] = useState('10:00');
  const [duration, setDuration] = useState('60');
  const [amount, setAmount] = useState<number | null>(null);
  const [currency, setCurrency] = useState(primaryAccount.currency);
  const [method, setMethod] = useState('');
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<ServiceStatus>('scheduled');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [paying, setPaying] = useState<{ open: boolean; editing: Transaction | null }>({ open: false, editing: null });

  useResetEffect(() => {
    if (!open) return;
    const c = clientById(editing?.clientId);
    setTitle(editing?.title ?? '');
    setTypeId(editing?.typeId ?? '');
    setClientName(c?.name ?? '');
    setPhone(c?.phone ?? '');
    setEmail(c?.email ?? '');
    setAddress(editing?.address ?? '');
    setDate(editing?.date ?? initialDate ?? today);
    const st = editing?.startTime ?? initialTime ?? '09:00';
    setStart(st);
    setEndMode(editing && !editing.endTime ? 'duration' : 'end');
    setEnd(editing?.endTime ?? `${String(Math.min(23, Number(st.slice(0, 2)) + 1)).padStart(2, '0')}:${st.slice(3)}`);
    setDuration(String(editing ? durationOf(editing) : 60));
    setAmount(editing ? editing.amount : null);
    setCurrency(editing?.currency ?? primaryAccount.currency);
    setMethod(editing?.paymentMethod ?? '');
    setDue(editing?.paymentDue ?? '');
    setNotes(editing?.notes ?? '');
    setStatus(editing?.status ?? 'scheduled');
    setErrors({});
  }, [open, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preenche contatos ao escolher um cliente já cadastrado.
  const pickClient = (name: string) => {
    setClientName(name);
    const c = clients.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    if (c) {
      if (!phone) setPhone(c.phone ?? '');
      if (!email) setEmail(c.email ?? '');
      if (!address && c.address) setAddress(c.address);
    }
  };

  const types = serviceTypes.filter((t) => !t.archived || t.id === editing?.typeId).sort((a, b) => a.order - b.order);
  const payments = useMemo(() => (editing ? paymentsOf(editing.id, transactions) : []), [editing, transactions]);
  const paid = editing ? paidAmount(editing.id, transactions) : 0;
  const payStatus = editing ? paymentStatus({ amount: amount ?? editing.amount, paymentDue: due || undefined, status }, paid, today) : 'pending';

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Errors = {};
    if (!title.trim()) e.title = 'Informe o nome do serviço.';
    if (!clientName.trim()) e.client = 'Informe o nome do cliente.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'E-mail inválido.';
    if (!isValidDateStr(date)) e.date = 'Informe a data.';
    if (!isValidTimeStr(start)) e.start = 'Informe o horário.';
    const dur = Number(duration);
    if (endMode === 'end') {
      if (!isValidTimeStr(end)) e.end = 'Informe o término.';
      else if (isValidTimeStr(start) && toMinutes(end) <= toMinutes(start)) e.end = 'O término deve ser depois do início.';
    } else if (!Number.isInteger(dur) || dur <= 0 || dur > 24 * 60) e.end = 'Duração em minutos (1 a 1440).';
    if (amount === null) e.amount = 'Informe o valor a cobrar (pode ser 0).';
    else if (editing && amount < paid) e.amount = `Já foram recebidos ${formatMoney(paid, currency)}; o valor não pode ser menor.`;
    if (due && !isValidDateStr(due)) e.due = 'Data inválida.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await saveService({
        id: editing?.id,
        title,
        typeId: typeId || null,
        client: { name: clientName, phone, email },
        address,
        date,
        startTime: start,
        endTime: endMode === 'end' ? end : undefined,
        durationMin: endMode === 'duration' ? dur : undefined,
        amount: amount ?? 0,
        currency,
        paymentMethod: method || undefined,
        paymentDue: due || undefined,
        notes,
        status,
      });
      toast.success(editing ? 'Serviço atualizado.' : 'Serviço cadastrado e adicionado à agenda.');
      onClose();
    } catch (er) {
      toast.error((er as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const refund = async (t: Transaction) => {
    const ok = await confirm({
      title: 'Estornar pagamento?',
      message: `A entrada de ${formatMoney(t.amount, currency)} de ${formatDate(t.date)} será removida do financeiro${t.affectsBalance === false ? ' (ela não alterava o saldo)' : ' e o saldo da conta recalculado'}. O valor volta a ficar a receber.`,
      confirmLabel: 'Estornar',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteTransaction(t.id);
      toast.success('Pagamento estornado.');
    } catch {
      toast.error('Não foi possível estornar.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Editar serviço' : 'Adicionar serviço'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="service-form" loading={saving}>
            {editing ? 'Salvar alterações' : 'Adicionar serviço'}
          </Button>
        </>
      }
    >
      <form id="service-form" className="form" onSubmit={submit} noValidate>
        <FormRow>
          <Field label="Nome do serviço" error={errors.title} required>
            <input className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Instalação elétrica" />
          </Field>
          <Field label="Tipo de serviço" hint={types.length ? undefined : 'Crie seus tipos na aba “Tipos”.'}>
            <select className="input" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              <option value="">Sem tipo</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.archived ? ' (arquivado)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </FormRow>

        <fieldset className="form-section">
          <legend>Cliente</legend>
          <FormRow>
            <Field label="Nome do cliente" error={errors.client} required>
              <input className="input" list="svc-clients" value={clientName} maxLength={80} onChange={(e) => pickClient(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="Telefone">
              <input className="input" type="tel" inputMode="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </FormRow>
          <datalist id="svc-clients">
            {clients.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
          <FormRow>
            <Field label="E-mail (opcional)" error={errors.email}>
              <input className="input" type="email" inputMode="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Endereço ou local">
              <input className="input" value={address} maxLength={160} onChange={(e) => setAddress(e.target.value)} />
            </Field>
          </FormRow>
        </fieldset>

        <fieldset className="form-section">
          <legend>Quando</legend>
          <FormRow>
            <Field label="Data do serviço" error={errors.date} required>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Início" error={errors.start} required>
              <input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
          </FormRow>
          <Segmented
            size="sm"
            label="Término ou duração"
            value={endMode}
            onChange={setEndMode}
            options={[
              { value: 'end', label: 'Horário de término' },
              { value: 'duration', label: 'Duração estimada' },
            ]}
          />
          {endMode === 'end' ? (
            <Field label="Término" error={errors.end} required>
              <input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          ) : (
            <Field label="Duração (minutos)" error={errors.end} required>
              <input className="input" type="number" inputMode="numeric" min={1} max={1440} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </Field>
          )}
        </fieldset>

        <fieldset className="form-section">
          <legend>Cobrança</legend>
          <FormRow>
            <Field label={`Valor a cobrar (${currency})`} error={errors.amount} required>
              <MoneyInput currency={currency} value={amount} onChange={setAmount} />
            </Field>
            <Field label="Moeda" hint={paid > 0 ? 'Não muda depois de receber pagamentos.' : undefined}>
              <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={paid > 0}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Forma de pagamento">
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">Não definida</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Data prevista de pagamento" error={errors.due} hint="Depois dela, o que faltar receber fica “Atrasado”.">
              <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Status do serviço">
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)}>
                {(Object.keys(SERVICE_STATUS_LABELS) as ServiceStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {SERVICE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <div className="field">
              <span className="field__label">Status do pagamento</span>
              <div className="pay-status-line">
                <PaymentStatusBadge status={payStatus} />
                <span className="muted small">calculado pelos pagamentos registrados</span>
              </div>
            </div>
          </FormRow>
        </fieldset>

        <Field label="Observações">
          <textarea className="input" rows={2} maxLength={800} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>

        {editing && (
          <fieldset className="form-section">
            <legend>Pagamentos recebidos</legend>
            <p className="muted small">
              Recebido {formatMoney(paid, editing.currency)} de {formatMoney(editing.amount, editing.currency)} · falta {formatMoney(remainingAmount(editing, paid), editing.currency)}. Mudar o status não cria nem remove dinheiro.
            </p>
            {payments.length > 0 && (
              <ul className="tx-list tx-list--compact">
                {payments.map((t) => (
                  <li key={t.id} className="tx-row">
                    <div className="tx-row__main">
                      <span className="tx-row__desc">
                        {formatMoney(t.amount, editing.currency)}
                        {t.affectsBalance === false && <span className="tx-effect">fora do saldo</span>}
                      </span>
                      <span className="tx-row__meta">
                        {formatDate(t.date)} · {accountById(t.accountId)?.name ?? 'Conta'}
                        {t.paymentMethod ? ` · ${t.paymentMethod}` : ''}
                      </span>
                    </div>
                    <div className="tx-row__actions">
                      <button type="button" className="icon-btn" onClick={() => setPaying({ open: true, editing: t })} aria-label={`Corrigir pagamento de ${formatDate(t.date)}`}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" className="icon-btn icon-btn--danger" onClick={() => refund(t)} aria-label={`Estornar pagamento de ${formatDate(t.date)}`}>
                        <Undo2 size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {remainingAmount(editing, paid) > 0 && (
              <div>
                <Button type="button" size="sm" variant="primary" icon={<CircleDollarSign size={15} />} onClick={() => setPaying({ open: true, editing: null })}>
                  Registrar pagamento
                </Button>
              </div>
            )}
          </fieldset>
        )}
      </form>
      <ServicePaymentDialog service={paying.open ? editing ?? null : null} editing={paying.editing} onClose={() => setPaying({ open: false, editing: null })} />
    </Modal>
  );
}
