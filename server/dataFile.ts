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

import { applyOp, emptyDoc, COLLECTIONS, type DataDoc, type Op } from '../src/lib/dataDoc.ts';
export { applyOp, emptyDoc, COLLECTIONS, type DataDoc, type Op };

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
