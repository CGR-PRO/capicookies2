/**
 * Verificação de novas versões no GitHub Releases.
 * - Nenhum token vem embutido no app. Em repositório privado, a consulta pública falha e o
 *   app orienta a baixar pela página de Releases logado na sua conta (ou, no desktop, a
 *   informar um token pessoal de leitura, guardado cifrado pelo sistema).
 * - A integridade do instalador é conferida pelo SHA-256 publicado no release.
 */

export interface ReleaseAsset {
  name: string;
  size: number;
  url: string;
  /** "sha256:<hex>" quando o GitHub informa. */
  digest?: string;
}

export interface ReleaseInfo {
  version: string;
  tag: string;
  name: string;
  publishedAt: string;
  notes: string;
  pageUrl: string;
  assets: ReleaseAsset[];
}

export class UpdateError extends Error {
  constructor(
    message: string,
    readonly kind: 'not-found' | 'unauthorized' | 'network' | 'rate-limit' | 'invalid',
  ) {
    super(message);
  }
}

/** Compara versões semânticas (1.2.10 > 1.2.9). Ignora o prefixo "v". */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => v.replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? 1 : -1;
  return 0;
}

export function isValidRepo(repo: string): boolean {
  return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo);
}

export async function fetchLatestRelease(repo: string, token?: string | null, fetcher: typeof fetch = fetch.bind(globalThis)): Promise<ReleaseInfo> {
  if (!isValidRepo(repo)) throw new UpdateError('Repositório inválido (use o formato dono/nome).', 'invalid');
  let res: Response;
  try {
    res = await fetcher(`https://api.github.com/repos/${repo}/releases/latest`, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } catch {
    throw new UpdateError('Sem conexão com o GitHub. Verifique a internet e tente de novo.', 'network');
  }
  if (res.status === 404) throw new UpdateError('Nenhuma versão publicada encontrada — ou o repositório é privado. Abra a página de Releases logado na sua conta do GitHub para baixar.', 'not-found');
  if (res.status === 401) throw new UpdateError('O token informado é inválido ou expirou.', 'unauthorized');
  if (res.status === 403 || res.status === 429) throw new UpdateError('Limite de consultas do GitHub atingido. Tente de novo mais tarde.', 'rate-limit');
  if (!res.ok) throw new UpdateError(`O GitHub respondeu com erro ${res.status}.`, 'network');
  const r = await res.json();
  if (typeof r?.tag_name !== 'string') throw new UpdateError('Resposta inesperada do GitHub.', 'invalid');
  return {
    version: r.tag_name.replace(/^v/i, ''),
    tag: r.tag_name,
    name: r.name || r.tag_name,
    publishedAt: r.published_at ?? r.created_at ?? '',
    notes: r.body ?? '',
    pageUrl: r.html_url ?? `https://github.com/${repo}/releases`,
    assets: Array.isArray(r.assets) ? r.assets.map((a: any) => ({ name: a.name, size: a.size, url: a.browser_download_url, digest: a.digest ?? undefined })) : [],
  };
}

/** Instalador adequado à plataforma atual. */
export function pickAsset(assets: ReleaseAsset[], platform: 'windows' | 'mac' | 'android' | 'other'): ReleaseAsset | undefined {
  const re = platform === 'windows' ? /win.*\.exe$/i : platform === 'mac' ? /mac.*\.(dmg|zip)$/i : platform === 'android' ? /\.apk$/i : /$^/;
  return assets.find((a) => re.test(a.name));
}

/** SHA-256 de um arquivo (para conferir um instalador baixado). */
export async function sha256Hex(data: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Lê "hash  nome" de um arquivo SHA256SUMS.txt. */
export function parseChecksums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

/** Confere o hash de um arquivo com o digest do release (ou SHA256SUMS). */
export function matchChecksum(fileName: string, hash: string, assets: ReleaseAsset[], sums?: Map<string, string>): 'ok' | 'mismatch' | 'unknown' {
  const h = hash.toLowerCase();
  const expected = assets.find((a) => a.name === fileName)?.digest?.replace(/^sha256:/i, '').toLowerCase() ?? sums?.get(fileName);
  if (expected) return expected === h ? 'ok' : 'mismatch';
  const known = [...assets.map((a) => a.digest?.replace(/^sha256:/i, '').toLowerCase()), ...(sums ? [...sums.values()] : [])].filter(Boolean);
  if (known.includes(h)) return 'ok';
  return known.length ? 'mismatch' : 'unknown';
}
