/**
 * Camada de persistência.
 *
 * `DataStore` é a interface usada por todo o aplicativo. A implementação padrão grava
 * localmente no IndexedDB do navegador (os dados sobrevivem a recarregamentos e ao
 * fechamento do navegador e nunca ficam no código-fonte).
 *
 * Para sincronizar entre dispositivos, basta criar outra implementação de `DataStore`
 * (por exemplo, sobre uma API autenticada ou Supabase/Firebase) e registrá-la em
 * `createStore()`. Nenhum componente precisa ser alterado.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Account, AgendaEvent, Category, Client, MediaRecord, RecurringExpense, ServiceJob, ServiceType, Transaction, Transfer } from './types';

export interface Collections {
  categories: Category;
  transactions: Transaction;
  recurring: RecurringExpense;
  events: AgendaEvent;
  media: MediaRecord;
  accounts: Account;
  transfers: Transfer;
  serviceTypes: ServiceType;
  clients: Client;
  services: ServiceJob;
}

export type CollectionName = keyof Collections;

export interface DataStore {
  list<C extends CollectionName>(col: C): Promise<Collections[C][]>;
  get<C extends CollectionName>(col: C, id: string): Promise<Collections[C] | undefined>;
  put<C extends CollectionName>(col: C, item: Collections[C]): Promise<void>;
  putMany<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void>;
  remove<C extends CollectionName>(col: C, id: string): Promise<void>;
  getKV<T>(key: string): Promise<T | undefined>;
  setKV<T>(key: string, value: T): Promise<void>;
  /** Apaga tudo; com keepMedia, preserva fotos e vídeos de fundo. */
  clearAll(options?: { keepMedia?: boolean }): Promise<void>;
  /** Onde os dados estão sendo salvos. */
  info?(): Promise<StorageInfo>;
  /** Substitui todos os itens de uma coleção (restauração parcial de backup). */
  replaceCollection<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void>;
  /** Cópia de segurança nomeada (antes de restaurar ou de atualizar a versão). */
  snapshot?(label: string): Promise<void>;
}

export type StorageInfo =
  | { kind: 'file'; path: string; migratedFromBrowser: boolean }
  | { kind: 'browser'; reason: string };

interface AppDB extends DBSchema {
  categories: { key: string; value: Category };
  transactions: { key: string; value: Transaction; indexes: { by_date: string } };
  recurring: { key: string; value: RecurringExpense };
  events: { key: string; value: AgendaEvent; indexes: { by_start: string } };
  media: { key: string; value: MediaRecord };
  accounts: { key: string; value: Account };
  transfers: { key: string; value: Transfer; indexes: { by_date: string } };
  serviceTypes: { key: string; value: ServiceType };
  clients: { key: string; value: Client };
  services: { key: string; value: ServiceJob; indexes: { by_date: string } };
  kv: { key: string; value: unknown };
}

const DB_NAME = 'agenda-financeira';
/** v1: dados originais · v2: contas e transferências · v3: Meus Serviços (migrações não destrutivas). */
const DB_VERSION = 3;

export class IndexedDBStore implements DataStore {
  private dbp: Promise<IDBPDatabase<AppDB>>;

  constructor(name = DB_NAME) {
    this.dbp = openDB<AppDB>(name, DB_VERSION, {
      upgrade(db, oldVersion) {
        // Só cria o que falta: os dados existentes nunca são apagados na atualização.
        if (oldVersion < 1) {
          db.createObjectStore('categories', { keyPath: 'id' });
          const tx = db.createObjectStore('transactions', { keyPath: 'id' });
          tx.createIndex('by_date', 'date');
          db.createObjectStore('recurring', { keyPath: 'id' });
          const ev = db.createObjectStore('events', { keyPath: 'id' });
          ev.createIndex('by_start', 'start');
          db.createObjectStore('media', { keyPath: 'id' });
          db.createObjectStore('kv');
        }
        if (oldVersion < 2) {
          db.createObjectStore('accounts', { keyPath: 'id' });
          const tr = db.createObjectStore('transfers', { keyPath: 'id' });
          tr.createIndex('by_date', 'date');
        }
        if (oldVersion < 3) {
          db.createObjectStore('serviceTypes', { keyPath: 'id' });
          db.createObjectStore('clients', { keyPath: 'id' });
          db.createObjectStore('services', { keyPath: 'id' }).createIndex('by_date', 'date');
        }
      },
    });
  }

  async list<C extends CollectionName>(col: C): Promise<Collections[C][]> {
    const db = await this.dbp;
    return (await db.getAll(col as any)) as Collections[C][];
  }

  async get<C extends CollectionName>(col: C, id: string): Promise<Collections[C] | undefined> {
    const db = await this.dbp;
    return (await db.get(col as any, id)) as Collections[C] | undefined;
  }

  async put<C extends CollectionName>(col: C, item: Collections[C]): Promise<void> {
    const db = await this.dbp;
    await db.put(col as any, item as any);
  }

  async putMany<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void> {
    const db = await this.dbp;
    const tx = db.transaction(col as any, 'readwrite');
    await Promise.all([...items.map((i) => tx.store.put(i as any)), tx.done]);
  }

  async remove<C extends CollectionName>(col: C, id: string): Promise<void> {
    const db = await this.dbp;
    await db.delete(col as any, id);
  }

  async getKV<T>(key: string): Promise<T | undefined> {
    const db = await this.dbp;
    return (await db.get('kv', key)) as T | undefined;
  }

  async setKV<T>(key: string, value: T): Promise<void> {
    const db = await this.dbp;
    await db.put('kv', value, key);
  }

  async clearAll(options?: { keepMedia?: boolean }): Promise<void> {
    const db = await this.dbp;
    const all = ['categories', 'transactions', 'recurring', 'events', 'media', 'accounts', 'transfers', 'serviceTypes', 'clients', 'services', 'kv'] as const;
    const names = options?.keepMedia ? all.filter((n) => n !== 'media') : all;
    const tx = db.transaction(names as any, 'readwrite');
    await Promise.all([...names.map((n) => tx.objectStore(n as any).clear()), tx.done]);
  }

  async info(): Promise<StorageInfo> {
    return { kind: 'browser', reason: 'Somente no navegador.' };
  }

  async replaceCollection<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void> {
    const db = await this.dbp;
    const tx = db.transaction(col as any, 'readwrite');
    await Promise.all([tx.store.clear(), ...items.map((i) => tx.store.put(i as any)), tx.done]);
  }

  /** No navegador, guarda até 3 cópias (sem fotos/vídeos) no próprio banco. */
  async snapshot(label: string): Promise<void> {
    const data: Record<string, unknown> = { label, at: new Date().toISOString(), settings: await this.getKV('settings') };
    for (const c of COLLECTION_NAMES) if (c !== 'media') data[c] = await this.list(c);
    const list = ((await this.getKV<unknown[]>('snapshots')) ?? []).slice(-2);
    await this.setKV('snapshots', [...list, data]);
  }

  /** true se houver algum dado salvo (usado para migrar para o arquivo). */
  async hasData(): Promise<boolean> {
    const db = await this.dbp;
    for (const n of ['transactions', 'accounts', 'recurring', 'events', 'categories', 'transfers', 'media', 'services', 'clients', 'serviceTypes'] as const) {
      if ((await db.count(n as any)) > 0) return true;
    }
    return (await db.get('kv', 'settings')) !== undefined;
  }
}

export const COLLECTION_NAMES: CollectionName[] = ['categories', 'transactions', 'recurring', 'events', 'media', 'accounts', 'transfers', 'serviceTypes', 'clients', 'services'];

type Op =
  | { op: 'replaceCol'; col: CollectionName; items: unknown[] }
  | { op: 'snapshot'; label: string }
  | { op: 'put'; col: CollectionName; item: unknown }
  | { op: 'putMany'; col: CollectionName; items: unknown[] }
  | { op: 'remove'; col: CollectionName; id: string }
  | { op: 'setKV'; key: string; value: unknown }
  | { op: 'clearAll'; keepMedia?: boolean };

interface FileDoc {
  collections: { [K in string]: Record<string, any> } & Record<CollectionName, Record<string, any>>;
  kv: Record<string, unknown>;
}

/**
 * Grava os dados em um arquivo JSON no computador, por meio da API local do servidor
 * (`npm run dev` / `npm run preview`). Os dados não dependem do cache do navegador:
 * funcionam em qualquer navegador e porta, e sobrevivem à limpeza de dados de navegação.
 * Mídias (fotos/vídeos) ficam em arquivos separados.
 */
export class FileStore implements DataStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private doc: FileDoc,
    private path: string,
    private migrated: boolean,
    private base = './api/dados',
    private fetcher: typeof fetch = fetch.bind(globalThis),
  ) {}

  /** Carrega o arquivo; se ele ainda não existir, copia os dados que estiverem no navegador. */
  static async open(base = './api/dados', fetcher: typeof fetch = fetch.bind(globalThis), legacy?: () => IndexedDBStore): Promise<FileStore> {
    const res = await fetcher(base, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!body?.doc?.collections) throw new Error('Resposta inválida');
    const store = new FileStore(body.doc, body.file, false, base, fetcher);
    if (!body.exists && legacy) {
      const old = legacy();
      if (await old.hasData()) {
        await store.importFrom(old);
        store.migrated = true;
      }
    }
    return store;
  }

  private async importFrom(old: IndexedDBStore): Promise<void> {
    for (const col of COLLECTION_NAMES) {
      const items = await old.list(col);
      if (col === 'media') for (const m of items as MediaRecord[]) await this.put('media', m);
      else if (items.length) await this.putMany(col, items as any);
    }
    for (const key of ['settings', 'seeded']) {
      const v = await old.getKV(key);
      if (v !== undefined) await this.setKV(key, v);
    }
  }

  /** Envia as operações em ordem; uma falha é repassada a quem salvou (nada é perdido em silêncio). */
  private send(ops: Op[]): Promise<void> {
    const run = async () => {
      const res = await this.fetcher(`${this.base}/ops`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ops),
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          msg = (await res.json()).error ?? msg;
        } catch {
          /* ignore */
        }
        throw new Error(`Não foi possível salvar no arquivo: ${msg}. Verifique se o programa (npm run dev) está aberto.`);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async list<C extends CollectionName>(col: C): Promise<Collections[C][]> {
    const items = Object.values(this.doc.collections[col] ?? {});
    // Mídias: só os metadados; o conteúdo é baixado sob demanda em get().
    if (col === 'media') return items.map((m) => ({ ...m, blob: new Blob() })) as Collections[C][];
    return items.map((i) => structuredClone(i)) as Collections[C][];
  }

  async get<C extends CollectionName>(col: C, id: string): Promise<Collections[C] | undefined> {
    const item = this.doc.collections[col]?.[id];
    if (!item) return undefined;
    if (col === 'media') {
      const res = await this.fetcher(`${this.base}/midia/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!res.ok) return undefined;
      const raw = await res.blob();
      return { ...item, blob: new Blob([raw], { type: item.type }) } as Collections[C];
    }
    return structuredClone(item) as Collections[C];
  }

  async put<C extends CollectionName>(col: C, item: Collections[C]): Promise<void> {
    if (col === 'media') {
      const m = item as MediaRecord;
      const res = await this.fetcher(`${this.base}/midia/${encodeURIComponent(m.id)}`, { method: 'PUT', body: m.blob });
      if (!res.ok) throw new Error('Não foi possível salvar a mídia no arquivo.');
      const { blob: _b, ...meta } = m;
      await this.send([{ op: 'put', col, item: meta }]);
      this.doc.collections.media[m.id] = meta;
      return;
    }
    await this.send([{ op: 'put', col, item }]);
    (this.doc.collections[col as string] as Record<string, unknown>)[(item as { id: string }).id] = structuredClone(item);
  }

  async putMany<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void> {
    if (!items.length) return;
    if (col === 'media') {
      for (const i of items) await this.put(col, i);
      return;
    }
    await this.send([{ op: 'putMany', col, items }]);
    for (const i of items) (this.doc.collections[col as string] as Record<string, unknown>)[(i as { id: string }).id] = structuredClone(i);
  }

  async remove<C extends CollectionName>(col: C, id: string): Promise<void> {
    await this.send([{ op: 'remove', col, id }]);
    delete (this.doc.collections[col as string] as Record<string, unknown>)[id];
  }

  async getKV<T>(key: string): Promise<T | undefined> {
    const v = this.doc.kv[key];
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async setKV<T>(key: string, value: T): Promise<void> {
    await this.send([{ op: 'setKV', key, value }]);
    this.doc.kv[key] = structuredClone(value);
  }

  async clearAll(options?: { keepMedia?: boolean }): Promise<void> {
    await this.send([{ op: 'clearAll', keepMedia: options?.keepMedia }]);
    const media = this.doc.collections.media;
    for (const c of COLLECTION_NAMES) this.doc.collections[c] = {};
    if (options?.keepMedia) this.doc.collections.media = media;
    this.doc.kv = {};
  }

  async info(): Promise<StorageInfo> {
    return { kind: 'file', path: this.path, migratedFromBrowser: this.migrated };
  }

  async replaceCollection<C extends CollectionName>(col: C, items: Collections[C][]): Promise<void> {
    if (col === 'media') {
      for (const id of Object.keys(this.doc.collections.media)) await this.remove('media', id);
      for (const m of items) await this.put('media', m as Collections['media']);
      return;
    }
    await this.send([{ op: 'replaceCol', col, items }]);
    (this.doc.collections as Record<string, Record<string, unknown>>)[col] = Object.fromEntries(items.map((i) => [(i as { id: string }).id, structuredClone(i)]));
  }

  async snapshot(label: string): Promise<void> {
    await this.send([{ op: 'snapshot', label }]);
  }
}

/**
 * Escolhe o armazenamento ao iniciar: arquivo no computador quando o servidor local
 * está disponível; caso contrário (ex.: site publicado), o navegador.
 */
class AutoStore implements DataStore {
  private inner: Promise<DataStore>;
  private reason = '';

  constructor() {
    // No celular, a ponte nativa responde à mesma API gravando no armazenamento do app.
    const nativeFetch = typeof window !== 'undefined' ? (window as { agendaNative?: { dataFetch?: typeof fetch } }).agendaNative?.dataFetch : undefined;
    this.inner = FileStore.open('./api/dados', nativeFetch ?? fetch.bind(globalThis), () => new IndexedDBStore()).catch((e) => {
      console.warn('Armazenamento em arquivo indisponível; usando o navegador.', e);
      this.reason = 'O servidor local não respondeu. Abra o programa com “npm run dev” para salvar em arquivo.';
      return new IndexedDBStore();
    });
  }

  list<C extends CollectionName>(col: C) {
    return this.inner.then((s) => s.list(col));
  }
  get<C extends CollectionName>(col: C, id: string) {
    return this.inner.then((s) => s.get(col, id));
  }
  put<C extends CollectionName>(col: C, item: Collections[C]) {
    return this.inner.then((s) => s.put(col, item));
  }
  putMany<C extends CollectionName>(col: C, items: Collections[C][]) {
    return this.inner.then((s) => s.putMany(col, items));
  }
  remove<C extends CollectionName>(col: C, id: string) {
    return this.inner.then((s) => s.remove(col, id));
  }
  getKV<T>(key: string) {
    return this.inner.then((s) => s.getKV<T>(key));
  }
  setKV<T>(key: string, value: T) {
    return this.inner.then((s) => s.setKV(key, value));
  }
  clearAll(options?: { keepMedia?: boolean }) {
    return this.inner.then((s) => s.clearAll(options));
  }
  replaceCollection<C extends CollectionName>(col: C, items: Collections[C][]) {
    return this.inner.then((s) => s.replaceCollection(col, items));
  }
  snapshot(label: string) {
    return this.inner.then((s) => s.snapshot?.(label));
  }
  async info(): Promise<StorageInfo> {
    const s = await this.inner;
    if (s instanceof FileStore) return s.info();
    return { kind: 'browser', reason: this.reason || 'Somente no navegador.' };
  }
}

export function createStore(): DataStore {
  return new AutoStore();
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
