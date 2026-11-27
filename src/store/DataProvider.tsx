import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createStore, newId, type DataStore, type StorageInfo } from '../lib/storage';
import { useToast } from './ToastProvider';
import { base64ToBytes, buildBackup, bytesToBase64, isFullBackup, SECTION_COLLECTIONS, type BackupData, type BackupSection, type MediaExport } from '../lib/backup';
import { APP_VERSION } from '../version';
import { defaultCategories, mergeSettings } from '../lib/defaults';
import { todayInTz } from '../lib/dates';
import { paymentKey } from '../lib/recurrence';
import { effectForEdit, effectForNew } from '../lib/finance';
import { accountHasMovements, migrateToAccounts, sortAccounts, validateTransfer } from '../lib/accounts';
import type { Account, AgendaEvent, Category, Client, MediaRecord, RecurringExpense, ServiceJob, ServiceStatus, ServiceType, Settings, Transaction, Transfer } from '../lib/types';
import { durationOf, paidAmount, validatePayment } from '../lib/services';

export type TransactionInput = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'affectsBalance' | 'balanceDate'> & { id?: string };
export type CategoryInput = Omit<Category, 'id' | 'createdAt'> & { id?: string };
export type RecurringInput = Omit<RecurringExpense, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
export type AccountInput = Omit<Account, 'id' | 'createdAt' | 'updatedAt' | 'isPrimary' | 'archived' | 'order'> & { id?: string };
export type TransferInput = Omit<Transfer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
export type ServiceTypeInput = Pick<ServiceType, 'name' | 'color'> & { id?: string };
export type ClientInput = Omit<Client, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
/** Serviço + dados do cliente digitados no formulário (o cliente é criado/atualizado pelo nome). */
export type ServiceInput = Omit<ServiceJob, 'id' | 'createdAt' | 'updatedAt' | 'clientId' | 'reschedules'> & {
  id?: string;
  client: { name: string; phone?: string; email?: string };
};
export interface ServicePaymentInput {
  amount: number;
  accountId: string;
  date: string;
  method?: string;
  notes?: string;
}
export type EventInput = Omit<AgendaEvent, 'id' | 'createdAt' | 'updatedAt' | 'remindedAt'> & { id?: string };

export interface BackupFile {
  app: 'agenda-financeira';
  /** 1 = antes das contas (importado com migração automática); 2 = com contas e transferências. */
  version: 1 | 2 | 3;
  exportedAt: string;
  settings: Settings;
  accounts?: Account[];
  transfers?: Transfer[];
  serviceTypes?: ServiceType[];
  clients?: Client[];
  services?: ServiceJob[];
  categories: Category[];
  transactions: Transaction[];
  recurring: RecurringExpense[];
  events: AgendaEvent[];
}

interface DataState {
  ready: boolean;
  loadError: string | null;
  settings: Settings;
  categories: Category[];
  accounts: Account[];
  transactions: Transaction[];
  transfers: Transfer[];
  recurring: RecurringExpense[];
  events: AgendaEvent[];
  serviceTypes: ServiceType[];
  clients: Client[];
  services: ServiceJob[];
  media: Omit<MediaRecord, 'blob'>[];
  today: string;
  /** Onde os dados estão salvos (arquivo no computador ou navegador). */
  storage: StorageInfo | null;
}

interface DataApi extends DataState {
  store: DataStore;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  saveCategory(input: CategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  saveTransaction(input: TransactionInput): Promise<Transaction>;
  deleteTransaction(id: string): Promise<void>;
  saveAccount(input: AccountInput): Promise<Account>;
  setAccountArchived(id: string, archived: boolean): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  saveTransfer(input: TransferInput): Promise<Transfer>;
  deleteTransfer(id: string): Promise<void>;
  saveServiceType(input: ServiceTypeInput): Promise<ServiceType>;
  setServiceTypeArchived(id: string, archived: boolean): Promise<void>;
  moveServiceType(id: string, dir: -1 | 1): Promise<void>;
  deleteServiceType(id: string): Promise<void>;
  saveClient(input: ClientInput): Promise<Client>;
  deleteClient(id: string): Promise<void>;
  saveService(input: ServiceInput): Promise<ServiceJob>;
  duplicateService(id: string): Promise<ServiceJob>;
  setServiceStatus(id: string, status: ServiceStatus): Promise<void>;
  rescheduleService(id: string, date: string, startTime: string, endTime?: string): Promise<void>;
  deleteService(id: string): Promise<void>;
  /** Registra (ou corrige, com paymentId) um pagamento: cria/edita uma entrada vinculada ao serviço. */
  saveServicePayment(serviceId: string, input: ServicePaymentInput, paymentId?: string): Promise<Transaction>;
  clientById(id: string | null | undefined): Client | undefined;
  serviceTypeById(id: string | null | undefined): ServiceType | undefined;
  saveRecurring(input: RecurringInput): Promise<RecurringExpense>;
  deleteRecurring(id: string): Promise<void>;
  payOccurrence(recurringId: string, due: string, paidOn: string, amount: number, accountId?: string): Promise<Transaction>;
  saveEvent(input: EventInput): Promise<AgendaEvent>;
  deleteEvent(id: string): Promise<void>;
  setEventDone(id: string, done: boolean): Promise<void>;
  markReminded(id: string): Promise<void>;
  addMedia(file: File): Promise<string>;
  removeMedia(id: string): Promise<void>;
  getMediaBlob(id: string): Promise<Blob | undefined>;
  /** Monta um backup com as seções escolhidas (fotos/vídeos em "visual"). */
  exportBackup(sections: BackupSection[]): Promise<BackupData>;
  restoreBackup(data: BackupData): Promise<void>;
  resetAll(): Promise<void>;
  categoryById(id: string | null | undefined): Category | undefined;
  accountById(id: string | null | undefined): Account | undefined;
  /** Conta principal (sempre existe após o carregamento). */
  primaryAccount: Account;
  /** Contas não arquivadas, em ordem de exibição. */
  activeAccounts: Account[];
}

const DataContext = createContext<DataApi | null>(null);

const nowIso = () => new Date().toISOString();


const PLACEHOLDER_ACCOUNT: Account = {
  id: '',
  name: 'Conta Principal',
  initialBalance: 0,
  currency: 'EUR',
  color: '#2a78d6',
  icon: 'wallet',
  isPrimary: true,
  archived: false,
  order: 0,
  createdAt: '',
  updatedAt: '',
};

export function DataProvider({ children, store: injected }: { children: ReactNode; store?: DataStore }) {
  const storeRef = useRef<DataStore>(injected ?? createStore());
  const store = storeRef.current;
  const [state, setState] = useState<DataState>(() => ({
    ready: false,
    loadError: null,
    settings: mergeSettings(undefined),
    categories: [],
    accounts: [],
    transactions: [],
    transfers: [],
    recurring: [],
    events: [],
    serviceTypes: [],
    clients: [],
    services: [],
    media: [],
    today: todayInTz(mergeSettings(undefined).timezone),
    storage: null,
  }));
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const stateRef = useRef(state);
  stateRef.current = state;

  const load = useCallback(async () => {
    try {
      const [savedSettings, categories, savedAccounts, savedTransactions, transfers, savedRecurring, events, media, seeded, serviceTypes, clients, services] = await Promise.all([
        store.getKV<Partial<Settings>>('settings'),
        store.list('categories'),
        store.list('accounts'),
        store.list('transactions'),
        store.list('transfers'),
        store.list('recurring'),
        store.list('events'),
        store.list('media'),
        store.getKV<boolean>('seeded'),
        store.list('serviceTypes'),
        store.list('clients'),
        store.list('services'),
      ]);
      let cats = categories;
      if (!seeded && cats.length === 0) {
        cats = defaultCategories(nowIso(), newId);
        await store.putMany('categories', cats);
        await store.setKV('seeded', true);
      }
      const settings = mergeSettings(savedSettings);
      const storage = (await store.info?.()) ?? null;
      // Atualização do app: cópia de segurança antes de qualquer migração de dados.
      const lastVersion = await store.getKV<string>('appVersion');
      if (lastVersion !== APP_VERSION) {
        const hasData = savedTransactions.length > 0 || savedAccounts.length > 0 || events.length > 0 || services.length > 0;
        if (hasData) await store.snapshot?.(`antes-da-versao-${APP_VERSION}${lastVersion ? `-vindo-da-${lastVersion}` : ''}`);
        await store.setKV('appVersion', APP_VERSION);
      }
      // Migração segura para contas: cria a Conta Principal com o saldo inicial existente
      // e associa a ela os lançamentos antigos. Nada é apagado; rodar de novo não muda nada.
      const mig = migrateToAccounts(settings, savedAccounts, savedTransactions, savedRecurring, newId, nowIso(), todayInTz(settings.timezone));
      if (mig.created) await store.put('accounts', mig.created);
      if (mig.transactions.length) await store.putMany('transactions', mig.transactions);
      if (mig.recurring.length) await store.putMany('recurring', mig.recurring);
      const txFix = new Map(mig.transactions.map((t) => [t.id, t]));
      const recFix = new Map(mig.recurring.map((r) => [r.id, r]));
      setState({
        ready: true,
        loadError: null,
        settings,
        categories: cats,
        accounts: mig.accounts,
        transactions: savedTransactions.map((t) => txFix.get(t.id) ?? t),
        transfers,
        recurring: savedRecurring.map((r) => recFix.get(r.id) ?? r),
        serviceTypes,
        clients,
        services,
        events,
        media: media.map(({ blob: _b, ...m }) => m),
        today: todayInTz(settings.timezone),
        storage,
      });
      if (storage?.kind === 'file' && storage.migratedFromBrowser) {
        toastRef.current.success(`Seus dados do navegador foram copiados para o arquivo ${storage.path}.`);
      }
    } catch (e) {
      console.error(e);
      setState((s) => ({
        ...s,
        ready: true,
        loadError: 'Não foi possível acessar o armazenamento local do navegador. Verifique se o modo privado ou bloqueio de dados está ativo.',
      }));
    }
  }, [store]);

  useEffect(() => {
    load();
    // Pede ao navegador armazenamento persistente (evita limpeza automática dos dados).
    navigator.storage?.persist?.().catch(() => undefined);
  }, [load]);

  // Mantém "hoje" atualizado no fuso configurado.
  useEffect(() => {
    const tick = () => {
      const t = todayInTz(stateRef.current.settings.timezone);
      if (t !== stateRef.current.today) setState((s) => ({ ...s, today: t }));
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [state.settings.timezone]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = mergeSettings({ ...stateRef.current.settings, ...patch });
      await store.setKV('settings', next);
      setState((s) => ({ ...s, settings: next, today: todayInTz(next.timezone) }));
    },
    [store],
  );

  const saveCategory = useCallback(
    async (input: CategoryInput) => {
      const name = input.name.trim();
      if (!name) throw new Error('Informe o nome da categoria.');
      const dup = stateRef.current.categories.find(
        (c) => c.type === input.type && c.name.toLowerCase() === name.toLowerCase() && c.id !== input.id,
      );
      if (dup) throw new Error('Já existe uma categoria com esse nome.');
      const existing = input.id ? stateRef.current.categories.find((c) => c.id === input.id) : undefined;
      const cat: Category = { ...input, name, id: existing?.id ?? newId(), createdAt: existing?.createdAt ?? nowIso() };
      await store.put('categories', cat);
      setState((s) => ({ ...s, categories: existing ? s.categories.map((c) => (c.id === cat.id ? cat : c)) : [...s.categories, cat] }));
      return cat;
    },
    [store],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      const s0 = stateRef.current;
      const now = nowIso();
      const affectedTx = s0.transactions.filter((t) => t.categoryId === id).map((t) => ({ ...t, categoryId: null, updatedAt: now }));
      const affectedRec = s0.recurring.filter((r) => r.categoryId === id).map((r) => ({ ...r, categoryId: null, updatedAt: now }));
      if (affectedTx.length) await store.putMany('transactions', affectedTx);
      if (affectedRec.length) await store.putMany('recurring', affectedRec);
      await store.remove('categories', id);
      const txMap = new Map(affectedTx.map((t) => [t.id, t]));
      const recMap = new Map(affectedRec.map((r) => [r.id, r]));
      setState((s) => ({
        ...s,
        categories: s.categories.filter((c) => c.id !== id),
        transactions: s.transactions.map((t) => txMap.get(t.id) ?? t),
        recurring: s.recurring.map((r) => recMap.get(r.id) ?? r),
      }));
    },
    [store],
  );

  const saveTransaction = useCallback(
    async (input: TransactionInput) => {
      if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('O valor deve ser maior que zero.');
      if (!input.description.trim()) throw new Error('Informe uma descrição.');
      if (!stateRef.current.accounts.some((a) => a.id === input.accountId)) throw new Error('Selecione uma conta válida.');
      const existing = input.id ? stateRef.current.transactions.find((t) => t.id === input.id) : undefined;
      const now = nowIso();
      // "Hoje" no fuso configurado decide se o lançamento altera o saldo (retroativos não alteram).
      const today = todayInTz(stateRef.current.settings.timezone);
      const effect = existing ? effectForEdit(existing, input.date, today) : effectForNew(input.date, today);
      const { affectsBalance: _a, balanceDate: _b, ...clean } = input as TransactionInput & Partial<Transaction>;
      const tx: Transaction = {
        ...clean,
        ...effect,
        description: input.description.trim(),
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('transactions', tx);
      // Substitui pelo id (nunca acrescenta um duplicado ao editar).
      setState((s) => ({
        ...s,
        transactions: existing ? s.transactions.map((t) => (t.id === tx.id ? tx : t)) : [...s.transactions, tx],
      }));
      return tx;
    },
    [store],
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      await store.remove('transactions', id);
      setState((s) => ({ ...s, transactions: s.transactions.filter((t) => t.id !== id) }));
    },
    [store],
  );

  const saveAccount = useCallback(
    async (input: AccountInput) => {
      const name = input.name.trim();
      if (!name) throw new Error('Informe o nome da conta.');
      if (name.length > 40) throw new Error('O nome deve ter no máximo 40 caracteres.');
      if (!Number.isInteger(input.initialBalance)) throw new Error('Saldo inicial inválido.');
      const s0 = stateRef.current;
      if (s0.accounts.some((a) => a.id !== input.id && a.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe uma conta com esse nome.');
      const existing = input.id ? s0.accounts.find((a) => a.id === input.id) : undefined;
      if (existing && existing.currency !== input.currency && accountHasMovements(existing.id, s0.transactions, s0.transfers, [])) {
        throw new Error('A moeda não pode ser alterada em uma conta que já tem movimentações.');
      }
      const now = nowIso();
      const acc: Account = {
        ...input,
        name,
        id: existing?.id ?? newId(),
        isPrimary: existing?.isPrimary ?? false,
        archived: existing?.archived ?? false,
        order: existing?.order ?? Math.max(0, ...s0.accounts.map((a) => a.order)) + 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('accounts', acc);
      setState((s) => ({ ...s, accounts: existing ? s.accounts.map((a) => (a.id === acc.id ? acc : a)) : [...s.accounts, acc] }));
      return acc;
    },
    [store],
  );

  const setAccountArchived = useCallback(
    async (id: string, archived: boolean) => {
      const acc = stateRef.current.accounts.find((a) => a.id === id);
      if (!acc) throw new Error('Conta não encontrada.');
      if (acc.isPrimary && archived) throw new Error('A conta principal não pode ser arquivada.');
      const next = { ...acc, archived, updatedAt: nowIso() };
      await store.put('accounts', next);
      setState((s) => ({ ...s, accounts: s.accounts.map((a) => (a.id === id ? next : a)) }));
    },
    [store],
  );

  const deleteAccount = useCallback(
    async (id: string) => {
      const s0 = stateRef.current;
      const acc = s0.accounts.find((a) => a.id === id);
      if (!acc) return;
      if (acc.isPrimary) throw new Error('A conta principal não pode ser excluída.');
      if (accountHasMovements(id, s0.transactions, s0.transfers, s0.recurring)) {
        throw new Error('Esta conta tem movimentações. Arquive-a para preservar o histórico.');
      }
      await store.remove('accounts', id);
      setState((s) => ({ ...s, accounts: s.accounts.filter((a) => a.id !== id) }));
    },
    [store],
  );

  const saveTransfer = useCallback(
    async (input: TransferInput) => {
      const err = validateTransfer(input, stateRef.current.accounts);
      if (err) throw new Error(err);
      const existing = input.id ? stateRef.current.transfers.find((t) => t.id === input.id) : undefined;
      const now = nowIso();
      const tr: Transfer = {
        ...input,
        description: input.description.trim() || 'Transferência entre contas',
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('transfers', tr);
      setState((s) => ({ ...s, transfers: existing ? s.transfers.map((t) => (t.id === tr.id ? tr : t)) : [...s.transfers, tr] }));
      return tr;
    },
    [store],
  );

  const deleteTransfer = useCallback(
    async (id: string) => {
      await store.remove('transfers', id);
      setState((s) => ({ ...s, transfers: s.transfers.filter((t) => t.id !== id) }));
    },
    [store],
  );

  /* ---------------- Meus Serviços ---------------- */

  const saveServiceType = useCallback(
    async (input: ServiceTypeInput) => {
      const name = input.name.trim();
      if (!name) throw new Error('Informe o nome do tipo de serviço.');
      if (name.length > 50) throw new Error('Máximo de 50 caracteres.');
      const s0 = stateRef.current;
      if (s0.serviceTypes.some((t) => t.id !== input.id && t.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe um tipo com esse nome.');
      const existing = input.id ? s0.serviceTypes.find((t) => t.id === input.id) : undefined;
      const now = nowIso();
      const t: ServiceType = {
        id: existing?.id ?? newId(),
        name,
        color: input.color,
        archived: existing?.archived ?? false,
        order: existing?.order ?? Math.max(0, ...s0.serviceTypes.map((x) => x.order)) + 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('serviceTypes', t);
      setState((s) => ({ ...s, serviceTypes: existing ? s.serviceTypes.map((x) => (x.id === t.id ? t : x)) : [...s.serviceTypes, t] }));
      return t;
    },
    [store],
  );

  const patchServiceTypes = useCallback(
    async (list: ServiceType[]) => {
      if (!list.length) return;
      await store.putMany('serviceTypes', list);
      const map = new Map(list.map((t) => [t.id, t]));
      setState((s) => ({ ...s, serviceTypes: s.serviceTypes.map((t) => map.get(t.id) ?? t) }));
    },
    [store],
  );

  const setServiceTypeArchived = useCallback(
    async (id: string, archived: boolean) => {
      const t = stateRef.current.serviceTypes.find((x) => x.id === id);
      if (t) await patchServiceTypes([{ ...t, archived, updatedAt: nowIso() }]);
    },
    [patchServiceTypes],
  );

  const moveServiceType = useCallback(
    async (id: string, dir: -1 | 1) => {
      const list = [...stateRef.current.serviceTypes].sort((a, b) => a.order - b.order);
      const i = list.findIndex((t) => t.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      const now = nowIso();
      await patchServiceTypes([
        { ...list[i], order: list[j].order, updatedAt: now },
        { ...list[j], order: list[i].order, updatedAt: now },
      ]);
    },
    [patchServiceTypes],
  );

  const deleteServiceType = useCallback(
    async (id: string) => {
      if (stateRef.current.services.some((sv) => sv.typeId === id)) throw new Error('Este tipo está em uso. Arquive-o para escondê-lo dos formulários.');
      await store.remove('serviceTypes', id);
      setState((s) => ({ ...s, serviceTypes: s.serviceTypes.filter((t) => t.id !== id) }));
    },
    [store],
  );

  const saveClient = useCallback(
    async (input: ClientInput) => {
      const name = input.name.trim();
      if (!name) throw new Error('Informe o nome do cliente.');
      if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) throw new Error('E-mail inválido.');
      const existing = input.id ? stateRef.current.clients.find((c) => c.id === input.id) : undefined;
      const now = nowIso();
      const c: Client = {
        ...input,
        name,
        phone: input.phone?.trim() || undefined,
        email: input.email?.trim() || undefined,
        address: input.address?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('clients', c);
      setState((s) => ({ ...s, clients: existing ? s.clients.map((x) => (x.id === c.id ? c : x)) : [...s.clients, c] }));
      return c;
    },
    [store],
  );

  const deleteClient = useCallback(
    async (id: string) => {
      if (stateRef.current.services.some((sv) => sv.clientId === id)) throw new Error('Este cliente tem serviços cadastrados. Exclua ou altere os serviços antes.');
      await store.remove('clients', id);
      setState((s) => ({ ...s, clients: s.clients.filter((c) => c.id !== id) }));
    },
    [store],
  );

  const putService = useCallback(
    async (sv: ServiceJob, existed: boolean) => {
      await store.put('services', sv);
      setState((s) => ({ ...s, services: existed ? s.services.map((x) => (x.id === sv.id ? sv : x)) : [...s.services, sv] }));
      return sv;
    },
    [store],
  );

  const saveService = useCallback(
    async (input: ServiceInput) => {
      const title = input.title.trim();
      if (!title) throw new Error('Informe o nome do serviço.');
      if (!input.client.name.trim()) throw new Error('Informe o nome do cliente.');
      if (!Number.isInteger(input.amount) || input.amount < 0) throw new Error('Valor inválido.');
      const s0 = stateRef.current;
      // Cliente: reaproveita o cadastro pelo nome (sem duplicar) e atualiza os contatos informados.
      const cname = input.client.name.trim();
      const found = s0.clients.find((c) => c.name.toLowerCase() === cname.toLowerCase());
      const client = await saveClient({
        id: found?.id,
        name: found?.name ?? cname,
        phone: input.client.phone?.trim() || found?.phone,
        email: input.client.email?.trim() || found?.email,
        address: found?.address ?? input.address,
        notes: found?.notes,
      });
      const existing = input.id ? s0.services.find((x) => x.id === input.id) : undefined;
      if (existing && existing.currency !== input.currency && paidAmount(existing.id, s0.transactions) > 0) {
        throw new Error('A moeda não pode mudar depois de registrar pagamentos.');
      }
      const now = nowIso();
      const { client: _c, ...rest } = input;
      const sv: ServiceJob = {
        ...rest,
        title,
        clientId: client.id,
        address: input.address?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        endTime: input.endTime || undefined,
        durationMin: input.endTime ? undefined : input.durationMin,
        paymentDue: input.paymentDue || undefined,
        reschedules: existing?.reschedules,
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      return putService(sv, !!existing);
    },
    [saveClient, putService],
  );

  const duplicateService = useCallback(
    async (id: string) => {
      const src = stateRef.current.services.find((x) => x.id === id);
      if (!src) throw new Error('Serviço não encontrado.');
      const now = nowIso();
      // A cópia começa agendada e sem pagamentos (dinheiro nunca é duplicado).
      return putService({ ...src, id: newId(), title: `${src.title} (cópia)`, status: 'scheduled', reschedules: undefined, createdAt: now, updatedAt: now }, false);
    },
    [putService],
  );

  const setServiceStatus = useCallback(
    async (id: string, status: ServiceStatus) => {
      const sv = stateRef.current.services.find((x) => x.id === id);
      if (!sv || sv.status === status) return;
      await putService({ ...sv, status, updatedAt: nowIso() }, true);
    },
    [putService],
  );

  const rescheduleService = useCallback(
    async (id: string, date: string, startTime: string, endTime?: string) => {
      const sv = stateRef.current.services.find((x) => x.id === id);
      if (!sv) throw new Error('Serviço não encontrado.');
      const now = nowIso();
      await putService(
        {
          ...sv,
          date,
          startTime,
          endTime: endTime || undefined,
          // Sem novo término, mantém a mesma duração do atendimento.
          durationMin: endTime ? undefined : durationOf(sv),
          status: 'rescheduled',
          reschedules: [...(sv.reschedules ?? []), { fromDate: sv.date, fromTime: sv.startTime, toDate: date, toTime: startTime, at: now }],
          updatedAt: now,
        },
        true,
      );
    },
    [putService],
  );

  const deleteService = useCallback(
    async (id: string) => {
      // Pagamentos recebidos continuam no financeiro (o dinheiro entrou), só deixam de estar vinculados.
      const s0 = stateRef.current;
      const sv = s0.services.find((x) => x.id === id);
      const now = nowIso();
      const linked = s0.transactions
        .filter((t) => t.serviceId === id)
        .map((t) => ({ ...t, serviceId: undefined, notes: [t.notes, `Serviço excluído: ${sv?.title ?? ''}`].filter(Boolean).join(' · '), updatedAt: now }));
      if (linked.length) await store.putMany('transactions', linked);
      await store.remove('services', id);
      const map = new Map(linked.map((t) => [t.id, t]));
      setState((s) => ({ ...s, services: s.services.filter((x) => x.id !== id), transactions: s.transactions.map((t) => map.get(t.id) ?? t) }));
    },
    [store],
  );

  const saveServicePayment = useCallback(
    async (serviceId: string, input: ServicePaymentInput, paymentId?: string) => {
      const s0 = stateRef.current;
      const sv = s0.services.find((x) => x.id === serviceId);
      if (!sv) throw new Error('Serviço não encontrado.');
      const acc = s0.accounts.find((a) => a.id === input.accountId);
      if (!acc) throw new Error('Selecione a conta que recebeu o pagamento.');
      if (acc.currency !== sv.currency) throw new Error(`Escolha uma conta em ${sv.currency}, a moeda deste serviço.`);
      const editing = paymentId ? s0.transactions.find((t) => t.id === paymentId && t.serviceId === serviceId) : undefined;
      if (paymentId && !editing) throw new Error('Pagamento não encontrado.');
      const err = validatePayment(sv, paidAmount(serviceId, s0.transactions), input.amount, editing?.amount ?? 0);
      if (err) throw new Error(err);
      // Categoria "Serviços" (entrada) criada uma vez e reaproveitada.
      let cat = s0.categories.find((c) => c.type === 'income' && c.name.toLowerCase() === 'serviços');
      if (!cat) cat = await saveCategory({ name: 'Serviços', type: 'income', color: '#1baf7a' });
      const client = s0.clients.find((c) => c.id === sv.clientId);
      return saveTransaction({
        id: editing?.id,
        type: 'income',
        accountId: acc.id,
        amount: input.amount,
        description: `Serviço: ${sv.title}${client ? ` — ${client.name}` : ''}`.slice(0, 120),
        categoryId: editing?.categoryId ?? cat.id,
        date: input.date,
        notes: input.notes?.trim() || undefined,
        serviceId,
        paymentMethod: input.method || undefined,
      });
    },
    [saveCategory, saveTransaction],
  );

  const saveRecurring = useCallback(
    async (input: RecurringInput) => {
      if (!input.name.trim()) throw new Error('Informe o nome da despesa.');
      if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error('O valor deve ser maior que zero.');
      const existing = input.id ? stateRef.current.recurring.find((r) => r.id === input.id) : undefined;
      const now = nowIso();
      const rec: RecurringExpense = {
        ...input,
        name: input.name.trim(),
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await store.put('recurring', rec);
      setState((s) => ({ ...s, recurring: existing ? s.recurring.map((r) => (r.id === rec.id ? rec : r)) : [...s.recurring, rec] }));
      return rec;
    },
    [store],
  );

  const deleteRecurring = useCallback(
    async (id: string) => {
      // Os pagamentos já realizados permanecem no histórico (o dinheiro realmente saiu).
      await store.remove('recurring', id);
      setState((s) => ({ ...s, recurring: s.recurring.filter((r) => r.id !== id) }));
    },
    [store],
  );

  const payOccurrence = useCallback(
    async (recurringId: string, due: string, paidOn: string, amount: number, accountId?: string) => {
      const s0 = stateRef.current;
      const rec = s0.recurring.find((r) => r.id === recurringId);
      if (!rec) throw new Error('Despesa fixa não encontrada.');
      const already = s0.transactions.find((t) => t.recurringId && paymentKey(t.recurringId, t.recurringDue ?? '') === paymentKey(recurringId, due));
      if (already) throw new Error('Este vencimento já foi pago.');
      const primaryId = s0.accounts.find((a) => a.isPrimary)?.id ?? '';
      return saveTransaction({
        type: 'expense',
        accountId: accountId ?? rec.accountId ?? primaryId,
        amount,
        description: rec.name,
        categoryId: rec.categoryId,
        date: paidOn,
        recurringId,
        recurringDue: due,
      });
    },
    [saveTransaction],
  );

  const saveEvent = useCallback(
    async (input: EventInput) => {
      if (!input.title.trim()) throw new Error('Informe um título.');
      if (input.end < input.start) throw new Error('O término deve ser posterior ao início.');
      const existing = input.id ? stateRef.current.events.find((e) => e.id === input.id) : undefined;
      const now = nowIso();
      const reminderChanged = !existing || existing.start !== input.start || existing.reminderMinutes !== input.reminderMinutes;
      const ev: AgendaEvent = {
        ...input,
        title: input.title.trim(),
        id: existing?.id ?? newId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        remindedAt: reminderChanged ? undefined : existing?.remindedAt,
      };
      await store.put('events', ev);
      setState((s) => ({ ...s, events: existing ? s.events.map((e) => (e.id === ev.id ? ev : e)) : [...s.events, ev] }));
      return ev;
    },
    [store],
  );

  const patchEvent = useCallback(
    async (id: string, patch: Partial<AgendaEvent>) => {
      const ev = stateRef.current.events.find((e) => e.id === id);
      if (!ev) return;
      const next = { ...ev, ...patch, updatedAt: nowIso() };
      await store.put('events', next);
      setState((s) => ({ ...s, events: s.events.map((e) => (e.id === id ? next : e)) }));
    },
    [store],
  );

  const deleteEvent = useCallback(
    async (id: string) => {
      await store.remove('events', id);
      setState((s) => ({ ...s, events: s.events.filter((e) => e.id !== id) }));
    },
    [store],
  );

  const addMedia = useCallback(
    async (file: File) => {
      const rec: MediaRecord = { id: newId(), name: file.name, type: file.type, size: file.size, blob: file, createdAt: nowIso() };
      await store.put('media', rec);
      const { blob: _b, ...meta } = rec;
      setState((s) => ({ ...s, media: [...s.media, meta] }));
      return rec.id;
    },
    [store],
  );

  const removeMedia = useCallback(
    async (id: string) => {
      await store.remove('media', id);
      setState((s) => ({ ...s, media: s.media.filter((m) => m.id !== id) }));
    },
    [store],
  );

  const getMediaBlob = useCallback(async (id: string) => (await store.get('media', id))?.blob, [store]);

  const exportBackup = useCallback(
    async (sections: BackupSection[]): Promise<BackupData> => {
      const st = stateRef.current;
      let media: MediaExport[] | undefined;
      if (sections.includes('visual')) {
        media = [];
        for (const m of st.media) {
          const rec = await store.get('media', m.id);
          if (!rec?.blob?.size) continue;
          media.push({ id: m.id, name: m.name, type: m.type, size: m.size, createdAt: m.createdAt, data: bytesToBase64(new Uint8Array(await rec.blob.arrayBuffer())) });
        }
      }
      return buildBackup(st, sections, { appVersion: APP_VERSION, media });
    },
    [store],
  );

  /**
   * Restaura um backup. Antes, cria uma cópia de segurança do estado atual.
   * Backup completo substitui tudo; parcial substitui só as seções que contém.
   */
  const restoreBackup = useCallback(
    async (data: BackupData) => {
      await store.snapshot?.('antes-de-restaurar-backup');
      const full = isFullBackup(data);
      if (full) {
        await store.clearAll({ keepMedia: !data.media });
        await store.setKV('seeded', true);
        await store.setKV('settings', mergeSettings(data.settings));
        await store.setKV('appVersion', APP_VERSION);
      }
      const cols = new Set(data.sections.flatMap((sec) => SECTION_COLLECTIONS[sec]));
      for (const col of cols) {
        if (col === 'media') continue;
        const items = (data as unknown as Record<string, unknown[] | undefined>)[col];
        if (items) await store.replaceCollection(col, items as never[]);
      }
      if (data.media && cols.has('media')) {
        const recs: MediaRecord[] = data.media.map((m) => ({ id: m.id, name: m.name, type: m.type, size: m.size, createdAt: m.createdAt, blob: new Blob([base64ToBytes(m.data) as BlobPart], { type: m.type }) }));
        await store.replaceCollection('media', recs);
      }
      if (!full && data.sections.includes('visual') && data.settings) {
        const cur = stateRef.current.settings;
        await store.setKV('settings', mergeSettings({ ...cur, background: data.settings.background ?? cur.background, theme: data.settings.theme ?? cur.theme, sidebarCollapsed: data.settings.sidebarCollapsed ?? cur.sidebarCollapsed }));
      }
      await load();
    },
    [store, load],
  );

  const resetAll = useCallback(async () => {
    await store.clearAll();
    await load();
  }, [store, load]);

  const api = useMemo<DataApi>(() => {
    const catMap = new Map(state.categories.map((c) => [c.id, c]));
    const accMap = new Map(state.accounts.map((a) => [a.id, a]));
    const clientMap = new Map(state.clients.map((c) => [c.id, c]));
    const typeMap = new Map(state.serviceTypes.map((t) => [t.id, t]));
    const sorted = sortAccounts(state.accounts);
    return {
      ...state,
      store,
      updateSettings,
      saveCategory,
      deleteCategory,
      saveTransaction,
      deleteTransaction,
      saveAccount,
      setAccountArchived,
      deleteAccount,
      saveTransfer,
      deleteTransfer,
      saveRecurring,
      deleteRecurring,
      payOccurrence,
      saveEvent,
      deleteEvent,
      setEventDone: (id, done) => patchEvent(id, { done }),
      markReminded: (id) => patchEvent(id, { remindedAt: nowIso() }),
      addMedia,
      removeMedia,
      getMediaBlob,
      exportBackup,
      restoreBackup,
      resetAll,
      categoryById: (id) => (id ? catMap.get(id) : undefined),
      accountById: (id) => (id ? accMap.get(id) : undefined),
      clientById: (id) => (id ? clientMap.get(id) : undefined),
      serviceTypeById: (id) => (id ? typeMap.get(id) : undefined),
      saveServiceType,
      setServiceTypeArchived,
      moveServiceType,
      deleteServiceType,
      saveClient,
      deleteClient,
      saveService,
      duplicateService,
      setServiceStatus,
      rescheduleService,
      deleteService,
      saveServicePayment,
      // Antes do carregamento ainda não há contas: um marcador neutro evita checagens de null.
      primaryAccount: sorted.find((a) => a.isPrimary) ?? sorted[0] ?? PLACEHOLDER_ACCOUNT,
      activeAccounts: sorted.filter((a) => !a.archived),
    };
  }, [state, store, saveServiceType, setServiceTypeArchived, moveServiceType, deleteServiceType, saveClient, deleteClient, saveService, duplicateService, setServiceStatus, rescheduleService, deleteService, saveServicePayment, updateSettings, saveCategory, deleteCategory, saveTransaction, deleteTransaction, saveAccount, setAccountArchived, deleteAccount, saveTransfer, deleteTransfer, saveRecurring, deleteRecurring, payOccurrence, saveEvent, deleteEvent, patchEvent, addMedia, removeMedia, getMediaBlob, exportBackup, restoreBackup, resetAll]);

  return <DataContext.Provider value={api}>{children}</DataContext.Provider>;
}

export function useData(): DataApi {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData fora do DataProvider');
  return ctx;
}
