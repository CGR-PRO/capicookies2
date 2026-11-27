import { describe, expect, it } from 'vitest';
import { ALL_SECTIONS, buildBackup, decryptBackup, encryptBackup, isEncrypted, isFullBackup, normalizeBackup, type Snapshot } from './backup';
import { DEFAULT_SETTINGS } from './defaults';

const snap: Snapshot = {
  settings: { ...DEFAULT_SETTINGS, theme: 'dark' },
  categories: [{ id: 'c', name: 'Salário', type: 'income', color: '#000', createdAt: '' }],
  accounts: [{ id: 'a', name: 'Principal', initialBalance: 100, currency: 'EUR', color: '#000', icon: 'wallet', isPrimary: true, archived: false, order: 0, createdAt: '', updatedAt: '' }],
  transactions: [{ id: 't', type: 'income', accountId: 'a', amount: 12345, description: 'x', categoryId: 'c', date: '2026-11-27', createdAt: '', updatedAt: '', affectsBalance: true, balanceDate: '2026-11-27' }],
  transfers: [],
  recurring: [],
  events: [],
  serviceTypes: [],
  clients: [{ id: 'cl', name: 'Ana', phone: '+353 1', createdAt: '', updatedAt: '' }],
  services: [],
};

describe('backup', () => {
  it('backup completo contém tudo, incluindo configurações', () => {
    const b = buildBackup(snap, ALL_SECTIONS);
    expect(isFullBackup(b)).toBe(true);
    expect(b.transactions).toHaveLength(1);
    expect(b.clients).toHaveLength(1);
    expect(b.settings?.theme).toBe('dark');
  });

  it('exporta seções separadas', () => {
    const fin = buildBackup(snap, ['financeiro']);
    expect(fin.transactions).toHaveLength(1);
    expect(fin.accounts).toHaveLength(1);
    expect(fin.clients).toBeUndefined();
    expect(fin.settings).toBeUndefined();
    const contas = buildBackup(snap, ['contas']);
    expect(contas.accounts).toHaveLength(1);
    expect(contas.transactions).toBeUndefined();
    const ag = buildBackup(snap, ['agenda']);
    expect(ag.clients).toHaveLength(1);
    expect(ag.transactions).toBeUndefined();
    const vis = buildBackup(snap, ['visual'], { media: [] });
    expect(vis.settings?.theme).toBe('dark');
    expect(vis.settings?.initialBalance).toBeUndefined();
    expect(vis.media).toEqual([]);
  });

  it('protegido por senha: só abre com a senha correta', async () => {
    const b = buildBackup(snap, ALL_SECTIONS);
    const enc = await encryptBackup(b, 'senha-forte');
    expect(isEncrypted(enc)).toBe(true);
    expect(JSON.stringify(enc)).not.toContain('Ana');
    expect(JSON.stringify(enc)).not.toContain('12345');
    const back = await decryptBackup(enc, 'senha-forte');
    expect(back.transactions?.[0].amount).toBe(12345);
    await expect(decryptBackup(enc, 'errada')).rejects.toThrow(/Senha incorreta/);
    const tampered = { ...enc, data: enc.data.slice(0, -4) + 'AAAA' };
    await expect(decryptBackup(tampered, 'senha-forte')).rejects.toThrow(/alterado/);
    await expect(encryptBackup(b, '123')).rejects.toThrow(/6 caracteres/);
  });

  it('lê backups antigos (v1/v2) como completos', () => {
    const v1 = { app: 'agenda-financeira', version: 1, exportedAt: 'x', settings: DEFAULT_SETTINGS, categories: [], transactions: [{ id: 'old' }], recurring: [], events: [] };
    const n = normalizeBackup(v1);
    expect(isFullBackup(n)).toBe(true);
    expect(n.transactions).toHaveLength(1);
  });

  it('lê o arquivo de dados agenda-financeira.json', () => {
    const file = { app: 'agenda-financeira', format: 1, updatedAt: 'u', collections: { transactions: { t: { id: 't' } }, accounts: { a: { id: 'a' } }, clients: {} }, kv: { settings: { theme: 'dark' } } };
    const n = normalizeBackup(file);
    expect(isFullBackup(n)).toBe(true);
    expect(n.transactions).toEqual([{ id: 't' }]);
    expect(n.accounts).toEqual([{ id: 'a' }]);
    expect(n.settings).toEqual({ theme: 'dark' });
  });

  it('rejeita arquivos que não são backups', () => {
    expect(() => normalizeBackup({ foo: 1 })).toThrow(/não é um backup/);
    expect(() => normalizeBackup({ app: 'agenda-financeira' })).toThrow(/inválido/);
  });
});
