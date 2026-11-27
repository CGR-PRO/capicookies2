/**
 * Agenda & Finanças — processo principal (Electron).
 *
 * - Serve o app compilado por um protocolo interno seguro (app://agenda/), sem servidor
 *   nem navegador externo.
 * - Os dados ficam num arquivo JSON na pasta do usuário (mesma lógica testada da versão
 *   web), com gravação atômica, cópias diárias e cópia antes de atualizações.
 * - Funciona offline; a internet só é usada para cotações e para verificar novas versões.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DataFile, type Op } from '../../server/dataFile';

const SCHEME = 'app';
const HOST = 'agenda';
const ORIGIN = `${SCHEME}://${HOST}`;
const WEB_DIR = path.join(__dirname, 'web');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true } },
]);

// Uma única instância: abrir o atalho de novo só traz a janela para frente.
if (!app.requestSingleInstanceLock()) app.quit();

let win: BrowserWindow | null = null;
let store: DataFile;

const dataDir = () => process.env.AGENDA_DATA_DIR || path.join(app.getPath('userData'), 'dados');
const tokenFile = () => path.join(app.getPath('userData'), 'update-token.bin');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

// Conexões externas permitidas: cotações e verificação de versões.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://economia.awesomeapi.com.br https://api.frankfurter.dev https://open.er-api.com https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** API local de dados (a mesma que o servidor de desenvolvimento oferece em /api/dados). */
async function handleApi(req: Request, url: URL): Promise<Response> {
  try {
    if (url.pathname === '/api/dados' && req.method === 'GET') return json(200, { exists: store.exists(), file: store.file, doc: store.read() });
    if (url.pathname === '/api/dados/ops' && req.method === 'POST') {
      const ops = (await req.json()) as Op[];
      if (!Array.isArray(ops)) return json(400, { error: 'Formato inválido' });
      store.apply(ops);
      return json(200, { ok: true });
    }
    const m = url.pathname.match(/^\/api\/dados\/midia\/([A-Za-z0-9-]{1,100})$/);
    if (m && req.method === 'PUT') {
      store.writeMedia(m[1], Buffer.from(await req.arrayBuffer()));
      return json(200, { ok: true });
    }
    if (m && req.method === 'GET') {
      const data = store.readMedia(m[1]);
      return data ? new Response(new Uint8Array(data), { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } }) : json(404, { error: 'Não encontrado' });
    }
    return json(404, { error: 'Rota desconhecida' });
  } catch (e) {
    return json(500, { error: (e as Error).message });
  }
}

function serveStatic(url: URL): Response {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(WEB_DIR, rel));
  // Nunca sai da pasta do app.
  if (!file.startsWith(WEB_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('Não encontrado', { status: 404 });
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const headers: Record<string, string> = { 'Content-Type': type };
  if (type.startsWith('text/html')) headers['Content-Security-Policy'] = CSP;
  return new Response(new Uint8Array(fs.readFileSync(file)), { status: 200, headers });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 380,
    minHeight: 560,
    title: 'Agenda & Finanças',
    backgroundColor: '#dbe7f4',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win?.show());
  // Links externos abrem no navegador do sistema; a janela nunca navega para fora do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) e.preventDefault();
  });
  void win.loadURL(`${ORIGIN}/index.html`);
}

function registerIpc() {
  ipcMain.handle('agenda:save-file', async (_e, name: string, bytes: Uint8Array) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('documents'), path.basename(name)) });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(bytes));
    return r.filePath;
  });
  ipcMain.handle('agenda:open-external', async (_e, url: string) => {
    if (/^https:\/\//.test(url)) await shell.openExternal(url);
  });
  ipcMain.handle('agenda:open-data-folder', async () => {
    fs.mkdirSync(store.dir, { recursive: true });
    await shell.openPath(store.dir);
  });
  // Token opcional do GitHub (repositório privado): guardado cifrado pelo sistema operacional.
  ipcMain.handle('agenda:get-token', async () => {
    try {
      if (!fs.existsSync(tokenFile()) || !safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(fs.readFileSync(tokenFile()));
    } catch {
      return null;
    }
  });
  ipcMain.handle('agenda:set-token', async (_e, token: string | null) => {
    if (!token) {
      fs.rmSync(tokenFile(), { force: true });
      return;
    }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('O sistema não oferece armazenamento cifrado.');
    fs.writeFileSync(tokenFile(), safeStorage.encryptString(token));
  });
  ipcMain.handle('agenda:app-info', async () => ({ version: app.getVersion(), platform: process.platform, dataDir: store.dir }));
}

app.whenReady().then(() => {
  store = new DataFile(dataDir());
  protocol.handle(SCHEME, (req) => {
    const url = new URL(req.url);
    if (url.host !== HOST) return new Response('Bloqueado', { status: 403 });
    if (url.pathname.startsWith('/api/dados')) return handleApi(req, url);
    return serveStatic(url);
  });
  void net; // a rede padrão do Electron é usada para as cotações (fetch no app).
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }])
      : null,
  );
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
