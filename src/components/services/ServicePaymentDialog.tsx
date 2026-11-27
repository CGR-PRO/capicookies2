import { useLayoutEffect as useResetEffect, useState, type FormEvent } from 'react';
import { Modal } from '../ui/Modal';
import { Field, FormRow } from '../ui/Field';
import { Button } from '../ui/Button';
import { MoneyInput } from '../ui/MoneyInput';
import { Toggle } from '../ui/Toggle';
import { useData } from '../../store/DataProvider';
import { useToast } from '../../store/ToastProvider';
import { PAYMENT_METHODS, paidAmount, remainingAmount, validatePayment } from '../../lib/services';
import { effectForEdit, effectForNew, balanceDateOf } from '../../lib/finance';
import { formatMoney } from '../../lib/money';
import { formatDate, isValidDateStr } from '../../lib/dates';
import type { ServiceJob, Transaction } from '../../lib/types';

interface Props {
  service: ServiceJob | null;
  /** Pagamento a corrigir; ausente = novo pagamento. */
  editing?: Transaction | null;
  onClose(): void;
}

/**
 * Registrar pagamento de um serviço: só aqui o dinheiro entra no financeiro.
 * Cria (ou corrige) uma entrada vinculada ao serviço, seguindo a regra de retroativos.
 */
export function ServicePaymentDialog({ service, editing, onClose }: Props) {
  const { transactions, activeAccounts, accounts, primaryAccount, today, saveServicePayment } = useData();
  const toast = useToast();
  const [full, setFull] = useState(true);
  const [amount, setAmount] = useState<number | null>(null);
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const paid = service ? paidAmount(service.id, transactions) : 0;
  const remaining = service ? remainingAmount(service, paid - (editing?.amount ?? 0)) : 0;
  const eligible = service ? [...activeAccounts, ...accounts.filter((a) => a.archived && a.id === editing?.accountId)].filter((a) => a.currency === service.currency) : [];

  useResetEffect(() => {
    if (!service) return;
    const rest = remainingAmount(service, paidAmount(service.id, transactions) - (editing?.amount ?? 0));
    setFull(editing ? editing.amount === rest : true);
    setAmount(editing ? editing.amount : rest);
    const preferred = eligible.find((a) => a.id === editing?.accountId) ?? eligible.find((a) => a.id === primaryAccount.id) ?? eligible[0];
    setAccountId(preferred?.id ?? '');
    setDate(editing?.date ?? today);
    setMethod(editing?.paymentMethod ?? service.paymentMethod ?? '');
    setNotes(editing?.notes ?? '');
    setError(null);
  }, [service, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!service) return <Modal open={false} onClose={onClose} title="">{null}</Modal>;

  const value = full ? remaining : amount;
  const eff = isValidDateStr(date) ? (editing ? effectForEdit(editing, date, today) : effectForNew(date, today)) : null;
  const bd = eff ? balanceDateOf({ date, ...eff }) : null;
  const effectHint = !eff
    ? undefined
    : bd === null
      ? 'Data anterior a hoje: entra nos relatórios do mês, mas não altera o saldo atual da conta.'
      : bd > today
        ? `Data futura: altera o saldo em ${formatDate(bd)}.`
        : 'Altera o saldo da conta escolhida.';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!eligible.length) {
      setError(`Nenhuma conta em ${service.currency}. Crie uma conta nessa moeda em Contas.`);
      return;
    }
    if (!isValidDateStr(date)) {
      setError('Informe a data do recebimento.');
      return;
    }
    const err = validatePayment(service, paid, value ?? 0, editing?.amount ?? 0);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await saveServicePayment(service.id, { amount: value!, accountId, date, method, notes }, editing?.id);
      toast.success(editing ? 'Pagamento corrigido.' : `Pagamento de ${formatMoney(value!, service.currency)} registrado.`);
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
      title={editing ? 'Corrigir pagamento' : 'Registrar pagamento'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="svc-pay-form" loading={saving} disabled={!editing && remaining <= 0}>
            {editing ? 'Salvar correção' : 'Confirmar recebimento'}
          </Button>
        </>
      }
    >
      <form id="svc-pay-form" className="form" onSubmit={submit} noValidate>
        <p>
          <strong>{service.title}</strong>
          <br />
          <span className="muted small">
            Valor do serviço {formatMoney(service.amount, service.currency)} · já recebido {formatMoney(paid - (editing?.amount ?? 0), service.currency)} · falta {formatMoney(remaining, service.currency)}
          </span>
        </p>
        {remaining <= 0 && !editing ? (
          <p className="status-text status-text--good">Este serviço já está totalmente pago.</p>
        ) : (
          <>
            <Toggle
              checked={full}
              onChange={(v) => {
                setFull(v);
                // Parcial: o campo começa vazio para digitar o valor recebido.
                if (!v && !editing) setAmount(null);
              }}
              label="Pagamento integral" description={full ? `Recebe os ${formatMoney(remaining, service.currency)} que faltam.` : 'Informe o valor recebido (pagamento parcial).'} />
            {!full && (
              <Field label={`Valor recebido (${service.currency})`} required>
                <MoneyInput currency={service.currency} value={amount} onChange={setAmount} />
              </Field>
            )}
            <FormRow>
              <Field label="Conta que recebeu" required hint={eligible.length ? undefined : `Crie uma conta em ${service.currency}.`}>
                <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {eligible.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Data do recebimento" required hint={effectHint}>
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </FormRow>
            <Field label="Forma de pagamento">
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">Não informada</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Observações">
              <input className="input" value={notes} maxLength={200} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </>
        )}
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
