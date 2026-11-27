/**
 * Ponte nativa da versão mobile (Capacitor).
 *
 * Implementa a mesma API local de dados (/api/dados) usada pelo servidor e pelo desktop,
 * gravando no armazenamento privado do app (Directory.Data):
 *   dados/agenda-financeira.json · dados/midia/<id> · dados/backups/
 * Gravação segura (arquivo temporário → substitui), cópia diária e cópias nomeadas
 * (antes de restaurar/atualizar). Os dados ficam só no aparelho e funcionam offline.
 */
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { applyOp, emptyDoc, COLLECTIONS, type DataDoc, type Op } from '../../src/lib/dataDoc';

const DIR = Directory.Data;
const BASE = 'dados';
const FILE = `${BASE}/agenda-financeira.json`;
const TMP = `${FILE}.tmp`;
const KEEP_BACKUPS = 30;

let doc: DataDoc | null = null;
let existed = false;
let lastBackupDay = '';
let queue: Promise<unknown> = Promise.resolve();

async function exists(path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory: DIR });
    return true;
  } catch {
    return false;
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    const r = await Filesystem.readFile({ path, directory: DIR, encoding: Encoding.UTF8 });
    return typeof r.data === 'string' ? r.data : await (r.data as Blob).text();
  } catch {
    return null;
  }
}

async function load(): Promise<DataDoc> {
  if (doc) return doc;
  // Se o app foi fechado no meio de uma gravação, o temporário é o mais recente.
  const raw = (await readText(FILE)) ?? (await readText(TMP));
  existed = raw !== null;
  if (!raw) return (doc = emptyDoc());
  let parsed: DataDoc;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('O arquivo de dados está corrompido. Restaure uma cópia em Configurações → Backup.');
  }
  const base = emptyDoc();
  for (const c of COLLECTIONS) base.collections[c] = parsed.collections?.[c] ?? {};
  base.kv = parsed.kv ?? {};
  base.updatedAt = parsed.updatedAt ?? base.updatedAt;
  return (doc = base);
}

async function pruneBackups(): Promise<void> {
  try {
    const { files } = await Filesystem.readdir({ path: `${BASE}/backups`, directory: DIR });
    const names = files.map((f) => (typeof f === 'string' ? f : f.name)).filter((n) => n.endsWith('.json')).sort();
    for (const n of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) await Filesystem.deleteFile({ path: `${BASE}/backups/${n}`, directory: DIR });
  } catch {
    /* pasta ainda não existe */
  }
}

async function backup(force: boolean, label = 'antes-de-apagar'): Promise<void> {
  if (!(await exists(FILE))) return;
  const day = new Date().toISOString().slice(0, 10);
  if (!force && day === lastBackupDay) return;
  const safe = label.replace(/[^a-z0-9.-]+/gi, '-').slice(0, 60);
  const name = force ? `agenda-financeira-${new Date().toISOString().replace(/[:.]/g, '-')}-${safe}.json` : `agenda-financeira-${day}.json`;
  const target = `${BASE}/backups/${name}`;
  if (force || !(await exists(target))) {
    await Filesystem.mkdir({ path: `${BASE}/backups`, directory: DIR, recursive: true }).catch(() => undefined);
    await Filesystem.copy({ from: FILE, to: target, directory: DIR, toDirectory: DIR });
  }
  lastBackupDay = day;
  await pruneBackups();
}

async function persist(next: DataDoc): Promise<void> {
  await backup(false);
  await Filesystem.writeFile({ path: TMP, data: JSON.stringify(next), directory: DIR, encoding: Encoding.UTF8, recursive: true });
  if (await exists(FILE)) await Filesystem.deleteFile({ path: FILE, directory: DIR });
  await Filesystem.rename({ from: TMP, to: FILE, directory: DIR, toDirectory: DIR });
  existed = true;
}

async function applyOps(ops: Op[]): Promise<void> {
  const cur = await load();
  const draft: DataDoc = JSON.parse(JSON.stringify(cur));
  if (ops.some((o) => o.op === 'clearAll')) await backup(true);
  for (const o of ops) if (o.op === 'snapshot') await backup(true, o.label);
  if (ops.every((o) => o.op === 'snapshot')) return;
  for (const op of ops) applyOp(draft, op);
  await persist(draft);
  doc = draft;
  if (ops.some((o) => o.op === 'clearAll' && !o.keepMedia)) await Filesystem.rmdir({ path: `${BASE}/midia`, directory: DIR, recursive: true }).catch(() => undefined);
  for (const o of ops) if (o.op === 'remove' && o.col === 'media') await Filesystem.deleteFile({ path: `${BASE}/midia/${o.id}`, directory: DIR }).catch(() => undefined);
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function dataFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  const method = (init?.method ?? 'GET').toUpperCase();
  const run = async (): Promise<Response> => {
    try {
      if (url.pathname.endsWith('/api/dados') && method === 'GET') {
        const d = await load();
        return json(200, { exists: existed, file: 'Armazenamento interno do app › dados/agenda-financeira.json', doc: d });
      }
      if (url.pathname.endsWith('/api/dados/ops') && method === 'POST') {
        const ops = JSON.parse(String(init?.body ?? '[]')) as Op[];
        if (!Array.isArray(ops)) return json(400, { error: 'Formato inválido' });
        await applyOps(ops);
        return json(200, { ok: true });
      }
      const m = url.pathname.match(/\/api\/dados\/midia\/([A-Za-z0-9-]{1,100})$/);
      if (m && method === 'PUT') {
        const body = init?.body as Blob;
        const bytes = new Uint8Array(await body.arrayBuffer());
        await Filesystem.writeFile({ path: `${BASE}/midia/${m[1]}`, data: toBase64(bytes), directory: DIR, recursive: true });
        return json(200, { ok: true });
      }
      if (m && method === 'GET') {
        try {
          const r = await Filesystem.readFile({ path: `${BASE}/midia/${m[1]}`, directory: DIR });
          const b64 = typeof r.data === 'string' ? r.data : toBase64(new Uint8Array(await (r.data as Blob).arrayBuffer()));
          const bin = atob(b64);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          return new Response(out, { status: 200 });
        } catch {
          return json(404, { error: 'Não encontrado' });
        }
      }
      return json(404, { error: 'Rota desconhecida' });
    } catch (e) {
      return json(500, { error: (e as Error).message });
    }
  };
  // Operações em ordem (nunca duas gravações ao mesmo tempo).
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

async function saveFile(name: string, data: Blob): Promise<string | null> {
  const safe = name.replace(/[^\w.-]+/g, '_');
  const bytes = new Uint8Array(await data.arrayBuffer());
  const r = await Filesystem.writeFile({ path: `exportar/${safe}`, data: toBase64(bytes), directory: Directory.Cache, recursive: true });
  try {
    // Abre a folha de compartilhamento: salvar em Arquivos/Drive, enviar por e-mail etc.
    await Share.share({ title: safe, files: [r.uri], dialogTitle: 'Salvar ou enviar o arquivo' });
    return safe;
  } catch {
    return null;
  }
}

window.agendaNative = {
  kind: 'mobile',
  dataFetch: dataFetch as typeof fetch,
  saveFile,
  openExternal: async (url: string) => {
    if (/^https:\/\//.test(url)) await Browser.open({ url });
  },
  appInfo: async () => {
    const info = await App.getInfo();
    return { version: info.version, platform: 'android' };
  },
};

// Botão "voltar" do Android: fecha modal/menu, volta de página ou minimiza o app.
void App.addListener('backButton', () => {
  const modal = document.querySelector('.modal');
  if (modal) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  const drawer = document.querySelector('.sidebar.is-open .sidebar__close') as HTMLButtonElement | null;
  if (drawer) {
    drawer.click();
    return;
  }
  if (location.hash && location.hash !== '#/' && location.hash !== '#') history.back();
  else void App.minimizeApp();
});

declare global {
  interface Window {
    agendaNative?: unknown;
  }
}
