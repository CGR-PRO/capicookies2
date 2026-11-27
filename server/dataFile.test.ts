import 'fake-indexeddb/auto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataFile, type Op } from './dataFile';
import { FileStore, IndexedDBStore } from '../src/lib/storage';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agenda-dados-'));

/** fetch falso que conversa diretamente com o DataFile (mesma lógica do plugin). */
function fakeFetch(store: DataFile): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    try {
      if (url.endsWith('/api/dados') && (!init?.method || init.method === 'GET')) return json(200, { exists: store.exists(), file: store.file, doc: store.read() });
      if (url.endsWith('/api/dados/ops')) {
        store.apply(JSON.parse(String(init!.body)) as Op[]);
        return json(200, { ok: true });
      }
      const m = url.match(/\/midia\/([A-Za-z0-9-]+)$/);
      if (m && init?.method === 'PUT') {
        store.writeMedia(m[1], Buffer.from(await (init.body as Blob).arrayBuffer()));
        return json(200, { ok: true });
      }
      if (m) {
        const d = store.readMedia(m[1]);
        return d ? new Response(d, { status: 200 }) : json(404, {});
      }
      return json(404, {});
    } catch (e) {
      return json(500, { error: (e as Error).message });
    }
  }) as typeof fetch;
}

const tx = (id: string, amount: number) => ({ id, type: 'income' as const, accountId: 'a', amount, description: 'x', categoryId: null, date: '2026-11-25', createdAt: '', updatedAt: '' });

describe('arquivo de dados', () => {
  it('grava em JSON legível e relê após reiniciar o programa', async () => {
    const dir = tmp();
    const f1 = new DataFile(dir);
    const s1 = await FileStore.open('/api/dados', fakeFetch(f1));
    await s1.put('transactions', tx('t1', 12345));
    await s1.setKV('settings', { primaryCurrency: 'EUR' });
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'agenda-financeira.json'), 'utf8'));
    expect(onDisk.collections.transactions.t1.amount).toBe(12345);

    // "Reinício": nova instância lendo do disco, sem cache nenhum.
    const s2 = await FileStore.open('/api/dados', fakeFetch(new DataFile(dir)));
    expect(await s2.list('transactions')).toEqual([tx('t1', 12345)]);
    expect(await s2.getKV('settings')).toEqual({ primaryCurrency: 'EUR' });
    await s2.put('transactions', { ...tx('t1', 12345), amount: 999 });
    await s2.remove('transactions', 't1');
    expect(await new DataFile(dir).read().collections.transactions).toEqual({});
  });

  it('guarda fotos/vídeos em arquivos separados, fora do JSON', async () => {
    const dir = tmp();
    const f = new DataFile(dir);
    const s = await FileStore.open('/api/dados', fakeFetch(f));
    await s.put('media', { id: 'm1', name: 'a.png', type: 'image/png', size: 3, blob: new Blob([new Uint8Array([1, 2, 3])]), createdAt: '' });
    expect(fs.readFileSync(path.join(dir, 'midia', 'm1'))).toEqual(Buffer.from([1, 2, 3]));
    expect(fs.readFileSync(f.file, 'utf8')).not.toContain('blob');
    const back = await s.get('media', 'm1');
    expect(new Uint8Array(await back!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    await s.remove('media', 'm1');
    expect(fs.existsSync(path.join(dir, 'midia', 'm1'))).toBe(false);
  });

  it('copia os dados que estavam no navegador na primeira vez (sem duplicar depois)', async () => {
    const browser = new IndexedDBStore('migracao-arquivo');
    await browser.put('transactions', tx('velho', 5000));
    await browser.setKV('settings', { initialBalance: 100000 });
    const dir = tmp();
    const s = await FileStore.open('/api/dados', fakeFetch(new DataFile(dir)), () => browser);
    expect((await s.info()).kind).toBe('file');
    expect(await s.info()).toMatchObject({ migratedFromBrowser: true });
    expect(await s.list('transactions')).toEqual([tx('velho', 5000)]);
    expect(await s.getKV('settings')).toEqual({ initialBalance: 100000 });
    // Com o arquivo já existente, o navegador não é lido de novo.
    await browser.put('transactions', tx('outro', 1));
    const again = await FileStore.open('/api/dados', fakeFetch(new DataFile(dir)), () => browser);
    expect(await again.list('transactions')).toHaveLength(1);
    expect(await again.info()).toMatchObject({ migratedFromBrowser: false });
  });

  it('faz cópia de segurança antes de apagar tudo e rejeita operações inválidas sem gravar nada', async () => {
    const dir = tmp();
    const f = new DataFile(dir);
    f.apply([{ op: 'put', col: 'transactions', item: tx('t1', 1) }]);
    expect(() => f.apply([{ op: 'put', col: 'transactions', item: tx('t2', 2) }, { op: 'put', col: 'nada' as any, item: {} }])).toThrow();
    expect(Object.keys(new DataFile(dir).read().collections.transactions)).toEqual(['t1']);
    f.apply([{ op: 'clearAll' }]);
    const backups = fs.readdirSync(path.join(dir, 'backups'));
    expect(backups.some((b) => b.includes('antes-de-apagar'))).toBe(true);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'backups', backups.find((b) => b.includes('antes'))!), 'utf8'));
    expect(saved.collections.transactions.t1.amount).toBe(1);
  });

  it('não sobrescreve um arquivo corrompido', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'agenda-financeira.json'), '{ quebrado');
    const f = new DataFile(dir);
    expect(() => f.apply([{ op: 'setKV', key: 'a', value: 1 }])).toThrow(/corrompido/);
    expect(fs.readFileSync(path.join(dir, 'agenda-financeira.json'), 'utf8')).toBe('{ quebrado');
  });

  it('substitui uma coleção inteira (restauração parcial) e cria cópia nomeada', async () => {
    const dir = tmp();
    const s = await FileStore.open('/api/dados', fakeFetch(new DataFile(dir)));
    await s.putMany('transactions', [tx('a', 1), tx('b', 2)]);
    await s.put('clients', { id: 'c1', name: 'Ana', createdAt: '', updatedAt: '' });
    await s.snapshot('antes-de-restaurar-backup');
    await s.replaceCollection('transactions', [tx('z', 9)]);
    const fresh = new DataFile(dir).read();
    expect(Object.keys(fresh.collections.transactions)).toEqual(['z']);
    expect(Object.keys(fresh.collections.clients)).toEqual(['c1']);
    const names = fs.readdirSync(path.join(dir, 'backups'));
    const snapFile = names.find((n) => n.includes('antes-de-restaurar-backup'))!;
    expect(snapFile).toBeTruthy();
    const snap = JSON.parse(fs.readFileSync(path.join(dir, 'backups', snapFile), 'utf8'));
    expect(Object.keys(snap.collections.transactions).sort()).toEqual(['a', 'b']);
  });
});
