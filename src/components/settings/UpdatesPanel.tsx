import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, FileCheck2, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import changelog from '../../../CHANGELOG.md?raw';
import { useData } from '../../store/DataProvider';
import { useToast } from '../../store/ToastProvider';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Badge } from '../ui/Glass';
import { APP_BUILD_DATE, APP_VERSION } from '../../version';
import { native, openExternal, platform } from '../../platform';
import { compareVersions, fetchLatestRelease, isValidRepo, matchChecksum, pickAsset, sha256Hex, type ReleaseInfo } from '../../lib/updates';
import { formatDate } from '../../lib/dates';

/** Repositório padrão de cada versão (cada uma consulta o seu). */
export const DEFAULT_REPOS = { desktop: 'cgr-pro/capicookies2', web: 'cgr-pro/capicookies2', mobile: 'cgr-pro/capicookies2' } as const;
// Quando o repositório agenda-mobile existir, troque o padrão do mobile para 'cgr-pro/agenda-mobile'.

/** Markdown simples (títulos e listas) do histórico de alterações, sem HTML injetado. */
function Changelog({ text, limit }: { text: string; limit?: number }) {
  const blocks: { level: number; title: string; items: string[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^(#{2,3})\s+(.*)$/);
    if (h) blocks.push({ level: h[1].length, title: h[2], items: [] });
    else if (/^\s*-\s+/.test(line) && blocks.length) blocks[blocks.length - 1].items.push(line.replace(/^\s*-\s+/, ''));
  }
  const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part.replace(/`/g, '')));
  let versions = 0;
  const shown = blocks.filter((b) => (b.level === 2 ? ++versions : versions) <= (limit ?? Infinity));
  return (
    <div className="changelog">
      {shown.map((b, i) =>
        b.level === 2 ? (
          <h4 key={i} className="changelog__version">
            {b.title}
          </h4>
        ) : (
          <div key={i}>
            <p className="changelog__section">{b.title}</p>
            <ul>{b.items.map((it, j) => <li key={j}>{bold(it)}</li>)}</ul>
          </div>
        ),
      )}
    </div>
  );
}

export function UpdatesPanel() {
  const { settings, updateSettings } = useData();
  const toast = useToast();
  const kind = platform();
  const n = native();
  const [repo, setRepo] = useState(settings.updateRepo ?? DEFAULT_REPOS[kind]);
  const [checking, setChecking] = useState(false);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [token, setToken] = useState('');
  const [verify, setVerify] = useState<{ name: string; hash: string; result: 'ok' | 'mismatch' | 'unknown' } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const os = kind === 'mobile' ? 'android' : /Mac/i.test(navigator.userAgent) ? 'mac' : /Win/i.test(navigator.userAgent) ? 'windows' : 'other';

  useEffect(() => {
    n?.getUpdateToken?.().then((t) => setHasToken(!!t)).catch(() => undefined);
  }, [n]);

  const check = async () => {
    if (!isValidRepo(repo)) {
      setError('Use o formato dono/repositório.');
      return;
    }
    if (repo !== (settings.updateRepo ?? DEFAULT_REPOS[kind])) await updateSettings({ updateRepo: repo });
    setChecking(true);
    setError(null);
    try {
      const t = (await n?.getUpdateToken?.()) ?? null;
      setRelease(await fetchLatestRelease(repo, t));
    } catch (e) {
      setRelease(null);
      setError((e as Error).message);
    } finally {
      setChecking(false);
      setCheckedAt(new Date().toISOString());
    }
  };

  const saveToken = async () => {
    try {
      await n?.setUpdateToken?.(token.trim() || null);
      setHasToken(!!token.trim());
      setToken('');
      toast.success(token.trim() ? 'Token guardado (cifrado pelo sistema).' : 'Token removido.');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const verifyFile = async (file?: File) => {
    if (!file) return;
    try {
      const hash = await sha256Hex(file);
      setVerify({ name: file.name, hash, result: matchChecksum(file.name, hash, release?.assets ?? []) });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const newer = release ? compareVersions(release.version, APP_VERSION) > 0 : false;
  const asset = release ? pickAsset(release.assets, os) : undefined;

  return (
    <div className="form">
      <div className="update-head">
        <div>
          <span className="muted small">Versão instalada</span>
          <strong className="update-version">{APP_VERSION}</strong>
          <span className="muted small">
            {kind === 'desktop' ? 'Computador' : kind === 'mobile' ? 'Celular' : 'Navegador'}
            {APP_BUILD_DATE ? ` · compilada em ${formatDate(APP_BUILD_DATE)}` : ''}
          </span>
        </div>
        <div>
          <span className="muted small">Última versão disponível</span>
          <strong className="update-version">{release ? release.version : '—'}</strong>
          <span className="muted small">{release?.publishedAt ? `publicada em ${formatDate(release.publishedAt.slice(0, 10))}` : checkedAt ? 'não verificada' : 'clique em Verificar'}</span>
        </div>
      </div>

      <Field label="Repositório de atualizações (GitHub)" hint="Cada versão consulta o seu: desktop e mobile podem usar repositórios diferentes.">
        <input className="input" value={repo} onChange={(e) => setRepo(e.target.value.trim())} spellCheck={false} />
      </Field>
      <div className="row gap wrap">
        <Button variant="primary" icon={<RefreshCw size={16} />} loading={checking} onClick={check}>
          Verificar atualizações
        </Button>
        <Button variant="ghost" icon={<ExternalLink size={16} />} onClick={() => openExternal(release?.pageUrl ?? `https://github.com/${repo}/releases`)}>
          Página de versões
        </Button>
      </div>

      {error && (
        <p className="status-text status-text--warning" role="status">
          <ShieldAlert size={14} aria-hidden /> {error}
        </p>
      )}
      {release && (
        <div className={`update-result${newer ? ' is-new' : ''}`} role="status">
          {newer ? (
            <>
              <Badge tone="info" icon={<Download size={12} />}>
                Nova versão {release.version}
              </Badge>
              <p className="small">
                Baixe o instalador {asset ? <strong>{asset.name}</strong> : 'na página de versões'} e instale por cima: seus dados são preservados (uma cópia de segurança é feita ao abrir a nova versão).
              </p>
              {asset && (
                <div className="row gap wrap">
                  <Button size="sm" variant="primary" icon={<Download size={15} />} onClick={() => openExternal(asset.url)}>
                    Baixar {asset.name.split('.').pop()?.toUpperCase()}
                  </Button>
                  {asset.digest && <code className="path small">SHA-256 {asset.digest.replace(/^sha256:/, '').slice(0, 16)}…</code>}
                </div>
              )}
            </>
          ) : (
            <Badge tone="good" icon={<CheckCircle2 size={12} />}>
              Você já tem a versão mais recente
            </Badge>
          )}
          {release.notes && <pre className="release-notes">{release.notes}</pre>}
        </div>
      )}

      <fieldset className="form-section">
        <legend>Conferir instalador baixado</legend>
        <p className="muted small">Selecione o arquivo baixado para calcular o SHA-256 e comparar com o publicado na versão (verifique antes para carregar a lista).</p>
        <input ref={fileRef} type="file" hidden onChange={(e) => verifyFile(e.target.files?.[0])} />
        <div>
          <Button size="sm" icon={<FileCheck2 size={15} />} onClick={() => fileRef.current?.click()}>
            Escolher arquivo
          </Button>
        </div>
        {verify && (
          <p className={`status-text ${verify.result === 'ok' ? 'status-text--good' : verify.result === 'mismatch' ? 'status-text--critical' : 'status-text--warning'}`}>
            {verify.result === 'ok' ? 'Arquivo íntegro: o SHA-256 confere com o publicado.' : verify.result === 'mismatch' ? 'ATENÇÃO: o SHA-256 não confere. Não instale este arquivo.' : 'Sem SHA-256 publicado para comparar. Compare manualmente com o arquivo SHA256SUMS.txt.'}
            <code className="path small">{verify.hash}</code>
          </p>
        )}
      </fieldset>

      {n?.setUpdateToken && (
        <fieldset className="form-section">
          <legend>Repositório privado (opcional)</legend>
          <p className="muted small">
            Para consultar um repositório privado, crie no GitHub um token pessoal <em>fine-grained</em> só com leitura de “Contents” desse repositório. Ele fica guardado cifrado pelo sistema neste computador e nunca é incluído no app ou nos backups.
          </p>
          <Field label={hasToken ? 'Token guardado ✓ (digite outro para trocar, ou deixe vazio e salve para remover)' : 'Token pessoal do GitHub'}>
            <input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
          <div>
            <Button size="sm" icon={<KeyRound size={15} />} onClick={saveToken}>
              {token.trim() ? 'Guardar token' : hasToken ? 'Remover token' : 'Guardar token'}
            </Button>
          </div>
        </fieldset>
      )}

      <fieldset className="form-section">
        <legend>Histórico de alterações</legend>
        <Changelog text={changelog} limit={showAll ? undefined : 1} />
        <div>
          <button type="button" className="link-btn" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Mostrar só a versão atual' : 'Ver todas as versões'}
          </button>
        </div>
      </fieldset>
    </div>
  );
}
