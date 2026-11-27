import { describe, expect, it } from 'vitest';
import { compareVersions, fetchLatestRelease, isValidRepo, matchChecksum, parseChecksums, pickAsset, sha256Hex } from './updates';

describe('atualizações', () => {
  it('compara versões', () => {
    expect(compareVersions('2.0.1', '2.0.0')).toBe(1);
    expect(compareVersions('v2.0.0', '2.0.0')).toBe(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.2', '1.2.1')).toBe(-1);
  });

  it('valida repositório', () => {
    expect(isValidRepo('cgr-pro/capicookies2')).toBe(true);
    expect(isValidRepo('https://github.com/x/y')).toBe(false);
  });

  it('lê o release e escolhe o instalador da plataforma', async () => {
    const fake = (async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v2.1.0',
          name: 'Versão 2.1.0',
          published_at: '2026-12-01T10:00:00Z',
          body: '- novidades',
          html_url: 'https://github.com/o/r/releases/tag/v2.1.0',
          assets: [
            { name: 'Agenda-Financas-Setup-2.1.0-win-x64.exe', size: 1, browser_download_url: 'u1', digest: 'sha256:' + 'a'.repeat(64) },
            { name: 'agenda-financas-2.1.0.apk', size: 2, browser_download_url: 'u2' },
          ],
        }),
        { status: 200 },
      )) as unknown as typeof fetch;
    const r = await fetchLatestRelease('o/r', null, fake);
    expect(r.version).toBe('2.1.0');
    expect(pickAsset(r.assets, 'windows')?.name).toContain('win-x64.exe');
    expect(pickAsset(r.assets, 'android')?.name).toContain('.apk');
  });

  it('repositório privado/sem versões dá mensagem clara; nunca envia token se não houver', async () => {
    let auth: string | undefined;
    const fake = (async (_u: string, init: RequestInit) => {
      auth = (init.headers as Record<string, string>).Authorization;
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    await expect(fetchLatestRelease('o/r', null, fake)).rejects.toThrow(/privado/);
    expect(auth).toBeUndefined();
  });

  it('confere a integridade (SHA-256) do instalador', async () => {
    const h = await sha256Hex(new Blob(['abc']));
    expect(h).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const sums = parseChecksums(`${h}  app.exe\n${'b'.repeat(64)} *outro.apk`);
    expect(sums.get('outro.apk')).toBe('b'.repeat(64));
    expect(matchChecksum('app.exe', h, [], sums)).toBe('ok');
    expect(matchChecksum('app.exe', 'c'.repeat(64), [], sums)).toBe('mismatch');
    expect(matchChecksum('renomeado.exe', h, [], sums)).toBe('ok');
    expect(matchChecksum('x.exe', h, [], new Map())).toBe('unknown');
    expect(matchChecksum('a.exe', h, [{ name: 'a.exe', size: 1, url: '', digest: 'sha256:' + h }])).toBe('ok');
  });
});
