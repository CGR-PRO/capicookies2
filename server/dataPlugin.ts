/**
 * Plugin do Vite que serve a API local de dados (/api/dados) a partir de um arquivo JSON.
 * Ativo em `npm run dev` e `npm run preview`. Só atende pedidos do próprio computador.
 */
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { DataFile, type Op } from './dataFile.ts';

const MAX_JSON = 50 * 1024 * 1024;
const MAX_MEDIA = 200 * 1024 * 1024;

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Conteúdo grande demais'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

const isLocal = (req: IncomingMessage) => {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
};

export function dataFilePlugin(): Plugin {
  const dir = process.env.AGENDA_DATA_DIR || path.resolve(process.cwd(), 'dados');
  const store = new DataFile(dir);

  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/dados')) return next();
    // Dados financeiros: nunca expostos a outros aparelhos da rede.
    if (!isLocal(req)) return send(res, 403, { error: 'Acesso permitido apenas neste computador.' });
    try {
      if (url.pathname === '/api/dados' && req.method === 'GET') {
        return send(res, 200, { exists: store.exists(), file: store.file, doc: store.read() });
      }
      if (url.pathname === '/api/dados/ops' && req.method === 'POST') {
        const ops = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8')) as Op[];
        if (!Array.isArray(ops)) return send(res, 400, { error: 'Formato inválido' });
        store.apply(ops);
        return send(res, 200, { ok: true });
      }
      const m = url.pathname.match(/^\/api\/dados\/midia\/([A-Za-z0-9-]{1,100})$/);
      if (m) {
        if (req.method === 'PUT') {
          store.writeMedia(m[1], await readBody(req, MAX_MEDIA));
          return send(res, 200, { ok: true });
        }
        if (req.method === 'GET') {
          const data = store.readMedia(m[1]);
          if (!data) return send(res, 404, { error: 'Não encontrado' });
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(data);
        }
      }
      return send(res, 404, { error: 'Rota desconhecida' });
    } catch (e) {
      return send(res, 500, { error: (e as Error).message });
    }
  };

  const banner = () => console.log(`\n  Dados salvos em: ${store.file}\n`);
  return {
    name: 'agenda-dados-em-arquivo',
    configureServer(server) {
      server.middlewares.use(handler);
      server.httpServer?.once('listening', banner);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
      server.httpServer?.once('listening', banner);
    },
  };
}
