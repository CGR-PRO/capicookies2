/**
 * Armazenamento em arquivo (lado do servidor local do Vite).
 *
 * Todos os dados ficam em `dados/agenda-financeira.json` dentro da pasta do projeto
 * (ou na pasta indicada em AGENDA_DATA_DIR). Fotos e vídeos de fundo ficam em
 * `dados/midia/`. A cada alteração o arquivo é regravado de forma atômica
 * (arquivo temporário + renomear), e cópias de segurança diárias são mantidas em
 * `dados/backups/`. Assim os dados não dependem do cache do navegador.
 */
import fs from 'node:fs';
import path from 'node:path';

export const COLLECTIONS = ['categories', 'transactions', 'recurring', 'events', 'media', 'accounts', 'transfers', 'serviceTypes', 'clients', 'services'] as const;
export type Col = (typeof COLLECTIONS)[number];

export interface DataDoc {
  app: 'agenda-financeira';
  format: 1;
  updatedAt: string;
  collections: Record<Col, Record<string, any>>;
  kv: Record<string, unknown>;
}

export type Op =
  | { op: 'replaceCol'; col: Col; items: any[] }
  | { op: 'snapshot'; label: string }
  | { op: 'put'; col: Col; item: any }
  | { op: 'putMany'; col: Col; items: any[] }
  | { op: 'remove'; col: Col; id: string }
  | { op: 'setKV'; key: string; value: unknown }
  | { op: 'clearAll'; keepMedia?: boolean };

export function emptyDoc(): DataDoc {
  const collections = {} as DataDoc['collections'];
  for (const c of COLLECTIONS) collections[c] = {};
  return { app: 'agenda-financeira', format: 1, updatedAt: new Date().toISOString(), collections, kv: {} };
}

const isCol = (c: unknown): c is Col => typeof c === 'string' && (COLLECTIONS as readonly string[]).includes(c);
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200;

/** Aplica uma operação ao documento (função pura de validação + mutação). Lança erro se inválida. */
export function applyOp(doc: DataDoc, op: Op): void {
  switch (op?.op) {
    case 'put':
    case 'putMany': {
      if (!isCol(op.col)) throw new Error('Coleção inválida');
      const items = op.op === 'put' ? [op.item] : op.items;
      if (!Array.isArray(items)) throw new Error('Itens inválidos');
      for (const it of items) {
        if (!it || typeof it !== 'object' || !validId(it.id)) throw new Error('Registro sem id');
        // Binários de mídia nunca vão para o JSON (ficam em dados/midia/).
        const { blob: _b, ...rest } = it;
        doc.collections[op.col][it.id] = op.col === 'media' ? rest : it;
      }
      break;
    }
    case 'replaceCol': {
      if (!isCol(op.col) || op.col === 'media' || !Array.isArray(op.items)) throw new Error('Substituição inválida');
      const next: Record<string, any> = {};
      for (const it of op.items) {
        if (!it || typeof it !== 'object' || !validId(it.id)) throw new Error('Registro sem id');
        next[it.id] = it;
      }
      doc.collections[op.col] = next;
      break;
    }
    case 'snapshot':
      // Tratado em DataFile.apply (cópia do arquivo); não altera os dados.
      return;
    case 'remove':
      if (!isCol(op.col) || !validId(op.id)) throw new Error('Remoção inválida');
      delete doc.collections[op.col][op.id];
      break;
    case 'setKV':
      if (typeof op.key !== 'string' || !op.key) throw new Error('Chave inválida');
      doc.kv[op.key] = op.value;
      break;
    case 'clearAll': {
      const media = doc.collections.media;
      const fresh = emptyDoc();
      if (op.keepMedia) fresh.collections.media = media;
      doc.collections = fresh.collections;
      doc.kv = {};
      break;
    }
    default:
      throw new Error('Operação desconhecida');
  }
  doc.updatedAt = new Date().toISOString();
}

export class DataFile {
  readonly dir: string;
  readonly file: string;
  readonly mediaDir: string;
  readonly backupDir: string;
  private doc: DataDoc | null = null;
  private lastBackupDay = '';

  constructor(dir: string, private keepBackups = 30) {
    this.dir = path.resolve(dir);
    this.file = path.join(this.dir, 'agenda-financeira.json');
    this.mediaDir = path.join(this.dir, 'midia');
    this.backupDir = path.join(this.dir, 'backups');
  }

  exists(): boolean {
    return fs.existsSync(this.file);
  }

  /** Lê o documento (do disco na primeira vez). Um arquivo corrompido nunca é sobrescrito em silêncio. */
  read(): DataDoc {
    if (this.doc) return this.doc;
    if (!this.exists()) return (this.doc = emptyDoc());
    const raw = fs.readFileSync(this.file, 'utf8');
    let parsed: DataDoc;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`O arquivo ${this.file} está corrompido. Restaure uma cópia de ${this.backupDir}.`);
    }
    const base = emptyDoc();
    for (const c of COLLECTIONS) base.collections[c] = parsed.collections?.[c] ?? {};
    base.kv = parsed.kv ?? {};
    base.updatedAt = parsed.updatedAt ?? base.updatedAt;
    return (this.doc = base);
  }

  apply(ops: Op[]): void {
    const doc = this.read();
    // Valida em uma cópia: ou todas as operações entram, ou nenhuma.
    const draft: DataDoc = JSON.parse(JSON.stringify(doc));
    if (ops.some((o) => o.op === 'clearAll')) this.backup(true);
    for (const o of ops) if (o.op === 'snapshot') this.backup(true, o.label);
    if (ops.every((o) => o.op === 'snapshot')) return;
    for (const op of ops) applyOp(draft, op);
    this.write(draft);
    if (ops.some((o) => o.op === 'clearAll' && !o.keepMedia)) this.clearMediaFiles();
    for (const op of ops) if (op.op === 'remove' && op.col === 'media') this.removeMedia(op.id);
    this.doc = draft;
  }

  private write(doc: DataDoc): void {
    fs.mkdirSync(this.dir, { recursive: true });
    this.backup(false);
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  /** Uma cópia por dia (e antes de apagar tudo), mantendo as últimas `keepBackups`. */
  private backup(force: boolean, label = 'antes-de-apagar'): void {
    if (!this.exists()) return;
    const day = new Date().toISOString().slice(0, 10);
    if (!force && day === this.lastBackupDay) return;
    fs.mkdirSync(this.backupDir, { recursive: true });
    const safe = label.replace(/[^a-z0-9.-]+/gi, '-').slice(0, 60);
    const name = force ? `agenda-financeira-${new Date().toISOString().replace(/[:.]/g, '-')}-${safe}.json` : `agenda-financeira-${day}.json`;
    const target = path.join(this.backupDir, name);
    if (force || !fs.existsSync(target)) fs.copyFileSync(this.file, target);
    this.lastBackupDay = day;
    const files = fs.readdirSync(this.backupDir).filter((f) => f.endsWith('.json')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - this.keepBackups))) fs.rmSync(path.join(this.backupDir, f), { force: true });
  }

  mediaPath(id: string): string {
    if (!/^[A-Za-z0-9-]{1,100}$/.test(id)) throw new Error('Id de mídia inválido');
    return path.join(this.mediaDir, id);
  }

  writeMedia(id: string, data: Buffer): void {
    fs.mkdirSync(this.mediaDir, { recursive: true });
    const p = this.mediaPath(id);
    fs.writeFileSync(`${p}.tmp`, data);
    fs.renameSync(`${p}.tmp`, p);
  }

  readMedia(id: string): Buffer | null {
    const p = this.mediaPath(id);
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  }

  removeMedia(id: string): void {
    fs.rmSync(this.mediaPath(id), { force: true });
  }

  private clearMediaFiles(): void {
    fs.rmSync(this.mediaDir, { recursive: true, force: true });
  }
}
