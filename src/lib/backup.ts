/**
 * Backups — formato único para web, desktop e celular.
 *
 * - Exporta tudo ou só algumas seções (financeiro, contas, agenda/serviços, visual).
 * - Opcionalmente protegido por senha: AES-GCM 256 com chave derivada por PBKDF2-SHA-256
 *   (WebCrypto). Sem a senha, o conteúdo não pode ser lido.
 * - Importa backups antigos (v1/v2), o novo formato (v3) e o arquivo de dados
 *   `agenda-financeira.json` gravado pelo app.
 */
import type { Account, AgendaEvent, Category, Client, RecurringExpense, ServiceJob, ServiceType, Settings, Transaction, Transfer } from './types';

export type BackupSection = 'financeiro' | 'contas' | 'agenda' | 'visual';

export const SECTION_LABELS: Record<BackupSection, { title: string; detail: string }> = {
  financeiro: { title: 'Dados financeiros', detail: 'Entradas, despesas, gastos fixos e categorias (inclui contas e transferências, das quais dependem).' },
  contas: { title: 'Contas e carteiras', detail: 'Contas, saldos iniciais e transferências.' },
  agenda: { title: 'Agenda, clientes e serviços', detail: 'Compromissos, tarefas, clientes, serviços e tipos de serviço.' },
  visual: { title: 'Configurações visuais', detail: 'Tema, barra lateral e fundo (incluindo fotos e vídeos).' },
};

export const ALL_SECTIONS: BackupSection[] = ['financeiro', 'contas', 'agenda', 'visual'];

export interface MediaExport {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: string;
  /** Conteúdo em base64. */
  data: string;
}

export interface BackupData {
  app: 'agenda-financeira';
  version: 3;
  exportedAt: string;
  appVersion?: string;
  sections: BackupSection[];
  settings?: Settings;
  categories?: Category[];
  accounts?: Account[];
  transactions?: Transaction[];
  transfers?: Transfer[];
  recurring?: RecurringExpense[];
  events?: AgendaEvent[];
  serviceTypes?: ServiceType[];
  clients?: Client[];
  services?: ServiceJob[];
  media?: MediaExport[];
}

export interface EncryptedBackup {
  app: 'agenda-financeira';
  format: 'encrypted';
  v: 1;
  exportedAt: string;
  sections: BackupSection[];
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}

export interface Snapshot {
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
}

/** Coleções que cada seção substitui ao restaurar. */
export const SECTION_COLLECTIONS: Record<BackupSection, (Exclude<keyof Snapshot, 'settings'> | 'media')[]> = {
  financeiro: ['categories', 'transactions', 'recurring', 'accounts', 'transfers'],
  contas: ['accounts', 'transfers'],
  agenda: ['events', 'serviceTypes', 'clients', 'services'],
  visual: ['media'],
};

/* ---------------- base64 ---------------- */

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/* ---------------- montar ---------------- */

export function buildBackup(snap: Snapshot, sections: BackupSection[], opts: { appVersion?: string; media?: MediaExport[] } = {}): BackupData {
  const has = (s: BackupSection) => sections.includes(s);
  const out: BackupData = { app: 'agenda-financeira', version: 3, exportedAt: new Date().toISOString(), appVersion: opts.appVersion, sections: [...sections] };
  if (has('financeiro')) {
    out.categories = snap.categories;
    out.transactions = snap.transactions;
    out.recurring = snap.recurring;
  }
  if (has('financeiro') || has('contas')) {
    out.accounts = snap.accounts;
    out.transfers = snap.transfers;
  }
  if (has('agenda')) {
    out.events = snap.events;
    out.serviceTypes = snap.serviceTypes;
    out.clients = snap.clients;
    out.services = snap.services;
  }
  // Configurações: completas num backup total; só as visuais num backup parcial.
  if (sections.length === ALL_SECTIONS.length) out.settings = snap.settings;
  else if (has('visual')) out.settings = { background: snap.settings.background, theme: snap.settings.theme, sidebarCollapsed: snap.settings.sidebarCollapsed } as Settings;
  if (has('visual') && opts.media) out.media = opts.media;
  return out;
}

export function isFullBackup(b: Pick<BackupData, 'sections'>): boolean {
  return ALL_SECTIONS.every((s) => b.sections.includes(s));
}

/* ---------------- ler qualquer formato ---------------- */

export class BackupError extends Error {}

/**
 * Normaliza qualquer arquivo aceito para BackupData v3:
 * backups v1/v2 (sem `sections`), v3, e o arquivo de dados `agenda-financeira.json`.
 */
export function normalizeBackup(raw: unknown): BackupData {
  const r = raw as Record<string, any>;
  if (!r || typeof r !== 'object' || r.app !== 'agenda-financeira') throw new BackupError('Este arquivo não é um backup da Agenda & Finanças.');
  if (r.format === 'encrypted') throw new BackupError('Backup protegido por senha.');
  // Arquivo de dados do app (dados/agenda-financeira.json)
  if (r.collections && typeof r.collections === 'object') {
    const c = r.collections as Record<string, Record<string, unknown>>;
    const vals = <T>(k: string) => Object.values(c[k] ?? {}) as T[];
    return {
      app: 'agenda-financeira',
      version: 3,
      exportedAt: r.updatedAt ?? new Date().toISOString(),
      sections: [...ALL_SECTIONS],
      settings: (r.kv?.settings ?? undefined) as Settings | undefined,
      categories: vals('categories'),
      accounts: vals('accounts'),
      transactions: vals('transactions'),
      transfers: vals('transfers'),
      recurring: vals('recurring'),
      events: vals('events'),
      serviceTypes: vals('serviceTypes'),
      clients: vals('clients'),
      services: vals('services'),
    };
  }
  if (!Array.isArray(r.transactions) && !Array.isArray(r.sections)) throw new BackupError('Arquivo de backup inválido.');
  const sections: BackupSection[] = Array.isArray(r.sections) ? r.sections.filter((s: string) => (ALL_SECTIONS as string[]).includes(s)) : [...ALL_SECTIONS];
  if (!sections.length) throw new BackupError('O backup não contém nenhuma seção reconhecida.');
  const arr = <T>(k: string) => (Array.isArray(r[k]) ? (r[k] as T[]) : undefined);
  return {
    app: 'agenda-financeira',
    version: 3,
    exportedAt: r.exportedAt ?? new Date().toISOString(),
    appVersion: r.appVersion,
    sections,
    settings: r.settings,
    categories: arr('categories'),
    accounts: arr('accounts'),
    transactions: arr('transactions'),
    transfers: arr('transfers'),
    recurring: arr('recurring'),
    events: arr('events'),
    serviceTypes: arr('serviceTypes'),
    clients: arr('clients'),
    services: arr('services'),
    media: arr('media'),
  };
}

export function describeBackup(b: BackupData): string {
  const parts: string[] = [];
  const n = (x?: unknown[]) => x?.length ?? 0;
  if (b.transactions) parts.push(`${n(b.transactions)} lançamento(s)`);
  if (b.accounts) parts.push(`${n(b.accounts)} conta(s)`);
  if (b.recurring) parts.push(`${n(b.recurring)} gasto(s) fixo(s)`);
  if (b.events) parts.push(`${n(b.events)} evento(s)`);
  if (b.services) parts.push(`${n(b.services)} serviço(s)`);
  if (b.clients) parts.push(`${n(b.clients)} cliente(s)`);
  if (b.media) parts.push(`${n(b.media)} foto(s)/vídeo(s)`);
  return parts.join(', ') || 'configurações';
}

/* ---------------- criptografia ---------------- */

const ITERATIONS = 310_000;

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(data: BackupData, password: string): Promise<EncryptedBackup> {
  if (password.length < 6) throw new BackupError('Use uma senha com pelo menos 6 caracteres.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plain));
  return {
    app: 'agenda-financeira',
    format: 'encrypted',
    v: 1,
    exportedAt: data.exportedAt,
    sections: data.sections,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
    data: bytesToBase64(enc),
  };
}

export function isEncrypted(raw: unknown): raw is EncryptedBackup {
  return !!raw && typeof raw === 'object' && (raw as EncryptedBackup).format === 'encrypted';
}

export async function decryptBackup(enc: EncryptedBackup, password: string): Promise<BackupData> {
  try {
    const key = await deriveKey(password, base64ToBytes(enc.kdf.salt), enc.kdf.iterations);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(enc.cipher.iv) as BufferSource }, key, base64ToBytes(enc.data) as BufferSource);
    return normalizeBackup(JSON.parse(new TextDecoder().decode(plain)));
  } catch (e) {
    if (e instanceof BackupError) throw e;
    // AES-GCM autentica o conteúdo: senha errada ou arquivo alterado falham aqui.
    throw new BackupError('Senha incorreta ou arquivo de backup alterado.');
  }
}

export function backupFileName(sections: BackupSection[], encrypted: boolean): string {
  const day = new Date().toISOString().slice(0, 10);
  const kind = sections.length === ALL_SECTIONS.length ? 'completo' : sections.join('-');
  return `backup-agenda-${kind}-${day}${encrypted ? '.protegido' : ''}.json`;
}
